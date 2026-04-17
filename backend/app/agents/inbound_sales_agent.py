"""
Inbound Sales Agent — Workflow 2: Inbound Sales Customer Enquiry.

Flow:
  1. detect_customer     — check if sender is existing customer or new lead
  2. parse_enquiry       — LLM extracts product/qty/dimensions/delivery date
  3. run_pricing         — call pricing engine (deterministic)
  4. compose_response    — LLM drafts quote email using customer first name + research
"""
from __future__ import annotations
from typing import TypedDict, Annotated, Optional
from langgraph.graph import StateGraph, END
from langgraph.graph.message import add_messages
from langchain_core.messages import HumanMessage, AIMessage, SystemMessage
from app.agents.base_agent import get_llm, COMPANY_CONTEXT


class InboundSalesState(TypedDict):
    messages: Annotated[list, add_messages]
    # ── Inputs ──────────────────────────────────────────────────────────
    enquiry_text: str
    sender_email: Optional[str]
    channel: str                      # EMAIL | WHATSAPP | PHONE
    # ── Resolved ────────────────────────────────────────────────────────
    customer_id: Optional[str]
    customer_name: Optional[str]
    is_existing_customer: bool
    primary_contact_name: Optional[str]
    company_profile: Optional[str]
    # ── Parsed enquiry ───────────────────────────────────────────────────
    # [{product_type, quantity, dimensions, delivery_date}]
    parsed_items: list[dict]
    requested_delivery_date: Optional[str]
    # ── Pricing ──────────────────────────────────────────────────────────
    pricing_result: Optional[dict]
    production_feasibility: Optional[dict]
    # ── Output ───────────────────────────────────────────────────────────
    draft_subject: Optional[str]
    draft_email: Optional[str]
    to_email: Optional[str]
    cc_emails: list[str]
    action_required: str
    knowledge_context: Optional[str]
    error: Optional[str]


def detect_customer_node(state: InboundSalesState) -> InboundSalesState:
    """
    Determine if this is an existing customer or a new lead.
    Actual DB lookup happens in the API layer before calling this agent.
    This node just logs the decision.
    """
    if state.get("is_existing_customer"):
        msg = f"Existing customer identified: {state.get('customer_name')}. Skipping lead logging."
    else:
        msg = "New enquiry — sender not in system. Will log as lead after processing."

    return {
        **state,
        "messages": state["messages"] + [AIMessage(content=msg)],
    }


def parse_enquiry_node(state: InboundSalesState) -> InboundSalesState:
    """LLM parses the enquiry to extract structured product/quantity/dimension data."""
    llm = get_llm(temperature=0.1)

    response = llm.invoke([
        SystemMessage(content=f"""{COMPANY_CONTEXT}
{state.get('knowledge_context') or ''}
You are parsing a customer enquiry for a wooden packaging company.
Extract structured data as JSON."""),
        HumanMessage(content=f"""Parse this enquiry and return JSON with:
{{
  "items": [
    {{
      "product_type": "PALLET|CRATE|CUSTOM",
      "quantity": <integer>,
      "length_mm": <number or null>,
      "width_mm": <number or null>,
      "height_mm": <number or null>,
      "heat_treatment_required": <bool>,
      "special_requirements": "<string or null>"
    }}
  ],
  "requested_delivery_date": "<YYYY-MM-DD or null>",
  "is_urgent": <bool>,
  "notes": "<any other relevant info>"
}}

Enquiry:
{state['enquiry_text']}
"""),
    ])

    import json
    import re
    parsed_items = []
    delivery_date = None
    try:
        raw = response.content
        # Extract JSON block
        match = re.search(r'\{.*\}', raw, re.DOTALL)
        if match:
            data = json.loads(match.group())
            parsed_items = data.get("items", [])
            delivery_date = data.get("requested_delivery_date")
    except Exception:
        parsed_items = []

    return {
        **state,
        "parsed_items": parsed_items,
        "requested_delivery_date": delivery_date,
        "messages": state["messages"] + [
            AIMessage(
                content=f"Enquiry parsed: {len(parsed_items)} item(s) identified.")
        ],
    }


def compose_inbound_response_node(state: InboundSalesState) -> InboundSalesState:
    """
    LLM composes a professional quote response email.
    Uses customer first name, company research, pricing result, and delivery date.
    """
    llm = get_llm(temperature=0.3)

    first_name = state.get("primary_contact_name") or "there"
    pricing = state.get("pricing_result") or {}
    feasibility = state.get("production_feasibility") or {}

    price_text = ""
    if pricing.get("final_price"):
        price_text = f"Total quoted price: ₹{pricing['final_price']:,.2f}"
        if pricing.get("master", {}).get("material_cost"):
            price_text += f" (material cost: ₹{pricing['master']['material_cost']:,.2f})"

    delivery_text = feasibility.get("earliest_delivery") or state.get(
        "requested_delivery_date") or "to be confirmed"

    system = f"""{COMPANY_CONTEXT}
{state.get('knowledge_context') or ''}
You are the Sales Agent composing a quote response to a customer enquiry.
Be professional, warm, and specific. Address the customer by first name.
Standard payment terms: 50% advance, 50% on delivery. GST at 18%."""

    prompt = f"""Compose a quote response email.

Customer first name: {first_name}
Company: {state.get('customer_name') or 'the customer'}
Company profile: {state.get('company_profile') or 'N/A'}

Enquiry items: {state.get('parsed_items')}
{price_text}
Committed delivery date: {delivery_text}

Include:
1. Thank them for their enquiry (use first name)
2. Confirm what we can supply (product, quantity, specs)
3. State the price clearly (total + per unit if possible)
4. State the delivery date
5. Payment terms (50% advance, 50% on delivery, GST 18%)
6. Call to action: confirm order or ask for PO

Write subject line first (prefix "Subject: "), then the email body.
Keep it under 250 words. Professional but warm."""

    response = llm.invoke(
        [SystemMessage(content=system), HumanMessage(content=prompt)])
    content = response.content

    subject = f"Quote for Your Packaging Enquiry — {state.get('customer_name', '')}"
    body = content
    if content.startswith("Subject:"):
        lines = content.split("\n", 2)
        subject = lines[0].replace("Subject:", "").strip()
        body = "\n".join(lines[1:]).strip()

    return {
        **state,
        "draft_subject": subject,
        "draft_email": body,
        "action_required": "AWAIT_APPROVAL",
        "messages": state["messages"] + [
            AIMessage(content=f"Quote response drafted.\nSubject: {subject}")
        ],
    }


def build_inbound_sales_graph() -> StateGraph:
    graph = StateGraph(InboundSalesState)
    graph.add_node("detect_customer", detect_customer_node)
    graph.add_node("parse_enquiry", parse_enquiry_node)
    graph.add_node("compose_response", compose_inbound_response_node)
    graph.set_entry_point("detect_customer")
    graph.add_edge("detect_customer", "parse_enquiry")
    graph.add_edge("parse_enquiry", "compose_response")
    graph.add_edge("compose_response", END)
    return graph.compile()


inbound_sales_graph = build_inbound_sales_graph()


async def run_inbound_sales_agent(
    enquiry_text: str,
    channel: str = "EMAIL",
    sender_email: str = None,
    customer_id: str = None,
    customer_name: str = None,
    is_existing_customer: bool = False,
    primary_contact_name: str = None,
    company_profile: str = None,
    to_email: str = None,
    cc_emails: list = None,
    pricing_result: dict = None,
    production_feasibility: dict = None,
    knowledge_context: str = None,
) -> InboundSalesState:
    initial = InboundSalesState(
        messages=[],
        enquiry_text=enquiry_text,
        sender_email=sender_email,
        channel=channel,
        customer_id=customer_id,
        customer_name=customer_name,
        is_existing_customer=is_existing_customer,
        primary_contact_name=primary_contact_name,
        company_profile=company_profile,
        parsed_items=[],
        requested_delivery_date=None,
        pricing_result=pricing_result,
        production_feasibility=production_feasibility,
        draft_subject=None,
        draft_email=None,
        to_email=to_email,
        cc_emails=cc_emails or [],
        action_required="NONE",
        knowledge_context=knowledge_context,
        error=None,
    )
    return await inbound_sales_graph.ainvoke(initial)
