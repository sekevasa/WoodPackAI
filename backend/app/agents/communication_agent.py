"""
Communication Agent — Workflow 7: Phone / Meeting Log via Agent Hub.

Flow:
  1. detect_workflow_context  — LLM identifies which workflow this conversation relates to
  2. extract_and_clarify      — LLM extracts structured data, identifies missing fields
  3. store_and_schedule       — deterministic: log communication, create follow-up task if needed
"""
from __future__ import annotations
from typing import TypedDict, Annotated, Optional
import json
import re
from langgraph.graph import StateGraph, END
from langgraph.graph.message import add_messages
from langchain_core.messages import HumanMessage, AIMessage, SystemMessage
from app.agents.base_agent import get_llm, COMPANY_CONTEXT


# Required fields per workflow context
WORKFLOW_REQUIRED_FIELDS = {
    "OUTBOUND_SALES": ["customer_name", "contact_name", "outcome", "next_action"],
    "INBOUND_SALES": ["customer_name", "product_interest", "quantity", "outcome"],
    "PROCUREMENT": ["supplier_name", "material", "outcome"],
    "GENERAL": ["customer_name", "summary", "outcome"],
}

OUTCOME_OPTIONS = [
    "INTERESTED", "NOT_INTERESTED", "FOLLOW_UP", "QUOTE_REQUESTED",
    "CONVERTED", "NO_RESPONSE", "MEETING_SCHEDULED", "OTHER"
]


class CommunicationAgentState(TypedDict):
    messages: Annotated[list, add_messages]
    # ── Inputs ──────────────────────────────────────────────────────────
    user_message: str                 # what the user typed in Agent Hub chat
    conversation_history: list[dict]  # previous turns in this session
    customer_id: Optional[str]        # pre-resolved if known
    knowledge_context: Optional[str]
    # ── Resolved ────────────────────────────────────────────────────────
    # OUTBOUND_SALES | INBOUND_SALES | PROCUREMENT | GENERAL
    workflow_context: Optional[str]
    # structured fields extracted from conversation
    extracted_data: Optional[dict]
    missing_fields: list[str]         # fields still needed
    # question to ask user if fields missing
    clarification_question: Optional[str]
    # ── Output ───────────────────────────────────────────────────────────
    comm_log_payload: Optional[dict]  # ready to persist to CommunicationLog
    # ready to persist to FollowUpTask if needed
    followup_task_payload: Optional[dict]
    agent_reply: Optional[str]        # what to show the user in chat
    action_required: str              # CLARIFY | LOG | DONE
    error: Optional[str]


def detect_workflow_context_node(state: CommunicationAgentState) -> CommunicationAgentState:
    """LLM identifies which workflow this conversation relates to."""
    llm = get_llm(temperature=0.1)

    history_text = "\n".join(
        f"{m['role'].upper()}: {m['content']}"
        for m in (state.get("conversation_history") or [])[-6:]
    )

    response = llm.invoke([
        SystemMessage(content=f"""{COMPANY_CONTEXT}
You are classifying a user message to determine which business workflow it relates to.
Respond with ONLY one of: OUTBOUND_SALES, INBOUND_SALES, PROCUREMENT, GENERAL"""),
        HumanMessage(content=f"""Conversation history:
{history_text}

Latest message: {state['user_message']}

Which workflow does this relate to?
- OUTBOUND_SALES: talking about reaching out to leads, follow-ups, pitching
- INBOUND_SALES: customer enquiry, quote, order, pricing
- PROCUREMENT: supplier, purchase order, material buying
- GENERAL: general conversation, training, other

Reply with just the workflow name."""),
    ])

    context = response.content.strip().upper()
    if context not in WORKFLOW_REQUIRED_FIELDS:
        context = "GENERAL"

    return {
        **state,
        "workflow_context": context,
        "messages": state["messages"] + [
            AIMessage(content=f"Workflow context detected: {context}")
        ],
    }


def extract_and_clarify_node(state: CommunicationAgentState) -> CommunicationAgentState:
    """
    LLM extracts structured data from the conversation.
    If required fields are missing, generates a clarifying question.
    """
    llm = get_llm(temperature=0.2)
    context = state.get("workflow_context") or "GENERAL"
    required = WORKFLOW_REQUIRED_FIELDS.get(context, [])

    history_text = "\n".join(
        f"{m['role'].upper()}: {m['content']}"
        for m in (state.get("conversation_history") or [])[-10:]
    )

    response = llm.invoke([
        SystemMessage(content=f"""{COMPANY_CONTEXT}
{state.get('knowledge_context') or ''}
You are extracting structured data from a user's description of a business conversation.
Extract what you can and identify what's missing. Return JSON only."""),
        HumanMessage(content=f"""Workflow: {context}
Required fields: {required}

Conversation:
{history_text}
USER: {state['user_message']}

Extract available data and return JSON:
{{
  "extracted": {{
    "customer_name": "<string or null>",
    "contact_name": "<string or null>",
    "channel": "PHONE|EMAIL|WHATSAPP|MEETING",
    "summary": "<string>",
    "outcome": "<one of: {', '.join(OUTCOME_OPTIONS)}>",
    "next_action": "<string or null>",
    "follow_up_needed": <bool>,
    "follow_up_days": <int or null>,
    "product_interest": "<string or null>",
    "quantity": "<string or null>",
    "supplier_name": "<string or null>",
    "material": "<string or null>",
    "communicated_at": "<YYYY-MM-DD or null>"
  }},
  "missing_required_fields": ["<field1>", ...],
  "clarification_question": "<question to ask user if fields missing, or null>"
}}"""),
    ])

    extracted = {}
    missing = []
    clarification = None
    try:
        raw = response.content
        match = re.search(r'\{.*\}', raw, re.DOTALL)
        if match:
            data = json.loads(match.group())
            extracted = data.get("extracted", {})
            missing = data.get("missing_required_fields", [])
            clarification = data.get("clarification_question")
    except Exception:
        missing = required
        clarification = f"Could you tell me more about this {context.lower().replace('_', ' ')} conversation? Specifically: {', '.join(required)}?"

    # Build comm log payload
    comm_payload = {
        "channel": extracted.get("channel", "PHONE"),
        "direction": "INBOUND",
        "summary": extracted.get("summary", state["user_message"]),
        "outcome": extracted.get("outcome", "OTHER"),
        "raw_content": state["user_message"],
        "communicated_at": extracted.get("communicated_at"),
    }
    if state.get("customer_id"):
        comm_payload["customer_id"] = state["customer_id"]

    # Build follow-up task if needed
    followup_payload = None
    if extracted.get("follow_up_needed") and not missing:
        followup_payload = {
            "workflow_type": context,
            "channel": extracted.get("channel", "EMAIL"),
            "subject": f"Follow-up: {extracted.get('customer_name', 'Lead')}",
            "draft_content": f"Hi {extracted.get('contact_name', 'there')},\n\nFollowing up on our conversation. {extracted.get('next_action', '')}",
            "followup_number": 1,
        }
        if extracted.get("follow_up_days"):
            from datetime import date, timedelta
            due = date.today() + \
                timedelta(days=int(extracted["follow_up_days"]))
            followup_payload["due_date"] = str(due)

    # Determine action
    if missing and clarification:
        action = "CLARIFY"
        agent_reply = clarification
    else:
        action = "LOG"
        outcome_label = extracted.get("outcome", "logged")
        agent_reply = f"Got it. I've logged this {context.lower().replace('_', ' ')} conversation"
        if extracted.get("customer_name"):
            agent_reply += f" with {extracted['customer_name']}"
        agent_reply += f" (outcome: {outcome_label})."
        if followup_payload:
            agent_reply += f" A follow-up task has been created."

    return {
        **state,
        "extracted_data": extracted,
        "missing_fields": missing,
        "clarification_question": clarification,
        "comm_log_payload": comm_payload,
        "followup_task_payload": followup_payload,
        "agent_reply": agent_reply,
        "action_required": action,
        "messages": state["messages"] + [AIMessage(content=agent_reply)],
    }


def build_communication_graph() -> StateGraph:
    graph = StateGraph(CommunicationAgentState)
    graph.add_node("detect_context", detect_workflow_context_node)
    graph.add_node("extract_clarify", extract_and_clarify_node)
    graph.set_entry_point("detect_context")
    graph.add_edge("detect_context", "extract_clarify")
    graph.add_edge("extract_clarify", END)
    return graph.compile()


communication_graph = build_communication_graph()


async def run_communication_agent(
    user_message: str,
    conversation_history: list = None,
    customer_id: str = None,
    knowledge_context: str = None,
) -> CommunicationAgentState:
    initial = CommunicationAgentState(
        messages=[],
        user_message=user_message,
        conversation_history=conversation_history or [],
        customer_id=customer_id,
        knowledge_context=knowledge_context,
        workflow_context=None,
        extracted_data=None,
        missing_fields=[],
        clarification_question=None,
        comm_log_payload=None,
        followup_task_payload=None,
        agent_reply=None,
        action_required="NONE",
        error=None,
    )
    return await communication_graph.ainvoke(initial)
