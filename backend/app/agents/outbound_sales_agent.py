"""
Outbound Sales Agent — Workflow 1: Outbound Sales Target Pipeline.

Flow:
  1. load_lead_context   — load CRM data: contacts, locations, preferred products, research
  2. compose_email       — LLM composes personalised outbound email (introduce → offer → meeting)
  3. schedule_followups  — create follow-up task chain based on lead config
"""
from __future__ import annotations
from typing import TypedDict, Annotated, Optional
from langgraph.graph import StateGraph, END
from langgraph.graph.message import add_messages
from langchain_core.messages import HumanMessage, AIMessage, SystemMessage
from app.agents.base_agent import get_llm, COMPANY_CONTEXT


class OutboundSalesState(TypedDict):
    messages: Annotated[list, add_messages]
    # ── Inputs ──────────────────────────────────────────────────────────
    customer_id: str
    customer_name: str
    company_profile: Optional[str]
    # {first_name, last_name, role, email, whatsapp}
    primary_contact: Optional[dict]
    secondary_contacts: list[dict]
    # [{product_name, target_price, estimated_monthly_qty}]
    preferred_products: list[dict]
    current_supplier: Optional[str]
    primary_location: Optional[str]   # city, state
    followup_frequency_days: int
    max_followups: int
    knowledge_context: Optional[str]  # injected from AgentKnowledge
    # ── Outputs ─────────────────────────────────────────────────────────
    draft_subject: Optional[str]
    draft_email: Optional[str]
    to_email: Optional[str]
    cc_emails: list[str]
    # [{followup_number, due_date, subject, draft}]
    followup_tasks: list[dict]
    action_required: str
    error: Optional[str]


def load_lead_context_node(state: OutboundSalesState) -> OutboundSalesState:
    """Validate we have enough context to compose a meaningful email."""
    contact = state.get("primary_contact") or {}
    if not contact.get("email") and not contact.get("whatsapp"):
        return {
            **state,
            "action_required": "ERROR",
            "error": "No email or WhatsApp for primary contact — cannot compose outbound email.",
            "messages": state["messages"] + [
                AIMessage(
                    content="Cannot proceed: primary contact has no email or WhatsApp.")
            ],
        }
    return {
        **state,
        "messages": state["messages"] + [
            AIMessage(
                content=f"Lead context loaded for {state['customer_name']}. Composing personalised outbound email.")
        ],
    }


def compose_outbound_email_node(state: OutboundSalesState) -> OutboundSalesState:
    """
    LLM composes a personalised outbound email.
    Structure: introduce company → offer specific product → request meeting.
    Uses company research, contact first name, preferred products, current supplier.
    """
    llm = get_llm(temperature=0.4)

    contact = state.get("primary_contact") or {}
    first_name = contact.get("first_name", "")
    products_text = ""
    if state.get("preferred_products"):
        products_text = "\n".join(
            f"  - {p.get('product_name') or p.get('product_description', 'packaging product')}"
            f"{f' (target: ₹{p[\"target_price\"]}/unit)' if p.get('target_price') else ''}"
            f"{f', ~{p[\"estimated_monthly_qty\"]} units/month' if p.get('estimated_monthly_qty') else ''}"
            for p in state["preferred_products"]
        )
    else:
        products_text = "  - Custom wooden pallets and crates"

    system = f"""{COMPANY_CONTEXT}
{state.get('knowledge_context') or ''}

You are the Sales Agent composing a personalised outbound email to a potential lead.
Your goal: make the pitch irresistible — be specific, relevant, and value-focused.
Structure: (1) Brief warm introduction using their first name, (2) Specific product offer 
relevant to their business with a compelling value proposition, (3) Clear call to action 
requesting a brief meeting or call.
Keep it under 200 words. No generic salutations. No fluff."""

    prompt = f"""Compose a personalised outbound sales email.

Recipient: {first_name} {contact.get('last_name', '')} ({contact.get('role', 'Decision Maker')})
Company: {state['customer_name']}
Location: {state.get('primary_location') or 'India'}
Current Supplier: {state.get('current_supplier') or 'Unknown'}
Company Profile / Research:
{state.get('company_profile') or 'No research available yet.'}

Products they may need:
{products_text}

Write the email subject line first (prefix with "Subject: "), then the email body.
Address them by first name: {first_name or 'Sir/Madam'}.
Highlight: our quality, reliability, competitive pricing, and local presence.
If they have a current supplier, subtly position why we are a better choice.
End with a specific ask: "Can we schedule a 15-minute call this week?"
"""

    response = llm.invoke([SystemMessage(content=system), HumanMessage(content=prompt)])
    content = response.content

    # Parse subject from response
    subject = f"Wooden Packaging Solutions for {state['customer_name']}"
    body = content
    if content.startswith("Subject:"):
        lines = content.split("\n", 2)
        subject = lines[0].replace("Subject:", "").strip()
        body = "\n".join(lines[1:]).strip()

    # Build To/CC
    contact_email = contact.get("email", "")
    cc_emails = [c["email"] for c in state.get("secondary_contacts", []) if c.get("email")]

    return {
        **state,
        "draft_subject": subject,
        "draft_email": body,
        "to_email": contact_email,
        "cc_emails": cc_emails,
        "action_required": "AWAIT_APPROVAL",
        "messages": state["messages"] + [AIMessage(content=f"Draft email composed.\nSubject: {subject}")],
    }


def schedule_followups_node(state: OutboundSalesState) -> OutboundSalesState:
    """
    Create follow-up task definitions (not persisted here — caller persists to DB).
    Each follow-up escalates slightly in tone.
    """
    from datetime import date, timedelta

    freq = state.get("followup_frequency_days") or 7
    max_fu = state.get("max_followups") or 3
    contact = state.get("primary_contact") or {}
    first_name = contact.get("first_name", "")
    company = state["customer_name"]

    followup_templates = [
        ("Following up — {company}", "Just checking if you had a chance to review my previous email about our wooden packaging solutions. I'd love to connect briefly."),
        ("Quick check-in — {company}", "I wanted to follow up once more. We've recently helped similar companies reduce packaging costs by 15-20%. Would a quick call make sense?"),
        ("Last note — {company}", "I don't want to keep filling your inbox, so this will be my last note for now. If packaging is ever a priority, I'd be glad to help. Feel free to reach out anytime."),
    ]

    tasks = []
    today = date.today()
    for i in range(min(max_fu, len(followup_templates))):
        tmpl_subject, tmpl_body = followup_templates[i]
        due = today + timedelta(days=freq * (i + 1))
        tasks.append({
            "followup_number": i + 1,
            "due_date": str(due),
            "subject": tmpl_subject.format(company=company),
            "draft_content": f"Hi {first_name or 'there'},\n\n{tmpl_body}\n\nBest regards,\n[Your Name]\nWoodPack Solutions",
            "channel": "EMAIL",
        })

    return {
        **state,
        "followup_tasks": tasks,
        "messages": state["messages"] + [
            AIMessage(content=f"Scheduled {len(tasks)} follow-up tasks (every {freq} days, max {max_fu}).")
        ],
    }


def build_outbound_sales_graph() -> StateGraph:
    graph = StateGraph(OutboundSalesState)
    graph.add_node("load_context", load_lead_context_node)
    graph.add_node("compose_email", compose_outbound_email_node)
    graph.add_node("schedule_followups", schedule_followups_node)
    graph.set_entry_point("load_context")
    graph.add_conditional_edges(
        "load_context",
        lambda s: END if s.get("action_required") == "ERROR" else "compose_email",
        {"compose_email": "compose_email", END: END},
    )
    graph.add_edge("compose_email", "schedule_followups")
    graph.add_edge("schedule_followups", END)
    return graph.compile()


outbound_sales_graph = build_outbound_sales_graph()


async def run_outbound_sales_agent(
    customer_id: str,
    customer_name: str,
    primary_contact: dict = None,
    secondary_contacts: list = None,
    preferred_products: list = None,
    company_profile: str = None,
    current_supplier: str = None,
    primary_location: str = None,
    followup_frequency_days: int = 7,
    max_followups: int = 3,
    knowledge_context: str = None,
) -> OutboundSalesState:
    initial = OutboundSalesState(
        messages=[],
        customer_id=customer_id,
        customer_name=customer_name,
        company_profile=company_profile,
        primary_contact=primary_contact or {},
        secondary_contacts=secondary_contacts or [],
        preferred_products=preferred_products or [],
        current_supplier=current_supplier,
        primary_location=primary_location,
        followup_frequency_days=followup_frequency_days,
        max_followups=max_followups,
        knowledge_context=knowledge_context,
        draft_subject=None,
        draft_email=None,
        to_email=None,
        cc_emails=[],
        followup_tasks=[],
        action_required="NONE",
        error=None,
    )
    return await outbound_sales_graph.ainvoke(initial)
