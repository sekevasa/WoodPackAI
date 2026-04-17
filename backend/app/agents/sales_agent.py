"""
Sales Agent - LangGraph implementation.
Handles: customer inquiry parsing, capacity check (via Production Agent),
quote generation, email draft creation.
"""
from typing import TypedDict, Annotated, Optional
from langgraph.graph import StateGraph, END
from langgraph.graph.message import add_messages
from langchain_core.messages import HumanMessage, AIMessage, SystemMessage
from app.agents.base_agent import get_llm, COMPANY_CONTEXT


class SalesAgentState(TypedDict):
    messages: Annotated[list, add_messages]
    inquiry_text: str
    customer_name: str
    customer_email: str
    order_items: list[dict]          # [{product, quantity, bom_id, specs}]
    production_feasibility: Optional[dict]
    pricing: Optional[dict]
    draft_email: Optional[str]
    action_required: str             # NONE, AWAIT_PRODUCTION, AWAIT_APPROVAL, DONE
    thread_id: Optional[str]
    error: Optional[str]


SALES_SYSTEM_PROMPT = f"""
{COMPANY_CONTEXT}

You are the Sales Agent. Your responsibilities:
1. Parse customer inquiries and extract: product type, quantity, dimensions, delivery date, special requirements
2. Coordinate with Production Planning Agent to check feasibility and get delivery timeline
3. Generate accurate quotes using the pricing formula
4. Draft professional email responses to customers
5. Flag any unusual requirements or pricing for human review

When parsing an inquiry:
- Extract all BoM references if mentioned
- Note any drawings or attachments referenced
- Identify if it's a standard product or custom packaging
- Check if the customer is in our system

Always present options to the human for approval before committing to a customer.
"""


def parse_inquiry_node(state: SalesAgentState) -> SalesAgentState:
    """Parse the customer inquiry and extract structured data."""
    llm = get_llm()
    messages = [
        SystemMessage(content=SALES_SYSTEM_PROMPT),
        HumanMessage(content=f"""
Parse this customer inquiry and extract structured information.
Return a JSON with: customer_name, products (list of {{product_type, quantity, dimensions, special_requirements}}),
requested_delivery_date, drawing_references, is_custom_packaging.

Inquiry:
{state['inquiry_text']}
"""),
    ]
    response = llm.invoke(messages)
    return {
        **state,
        "messages": state["messages"] + [AIMessage(content=response.content)],
        "action_required": "AWAIT_PRODUCTION",
    }


def check_production_feasibility_node(state: SalesAgentState) -> SalesAgentState:
    """
    This node signals that we need production feasibility data.
    In the full graph, this triggers the Production Agent.
    The actual inter-agent call happens via the API orchestrator.
    """
    return {
        **state,
        "action_required": "AWAIT_PRODUCTION",
        "messages": state["messages"] + [
            AIMessage(
                content="Checking production capacity and inventory with Production Planning Agent...")
        ],
    }


def generate_quote_node(state: SalesAgentState) -> SalesAgentState:
    """Generate quote once production feasibility is confirmed."""
    llm = get_llm()

    feasibility = state.get("production_feasibility", {})
    pricing = state.get("pricing", {})

    messages = [
        SystemMessage(content=SALES_SYSTEM_PROMPT),
        HumanMessage(content=f"""
Generate a professional quote email draft for the customer.

Customer: {state.get('customer_name')}
Order Items: {state.get('order_items')}
Production Feasibility: {feasibility}
Pricing: {pricing}

The email should include:
- Thank the customer for their inquiry
- Confirm what we can deliver
- State the price (total and per unit)
- State the committed delivery date
- Payment terms (standard: 50% advance, 50% on delivery)
- GST applicable at 18%
- Any conditions or notes

Keep it professional and concise.
"""),
    ]
    response = llm.invoke(messages)
    return {
        **state,
        "draft_email": response.content,
        "action_required": "AWAIT_APPROVAL",
        "messages": state["messages"] + [AIMessage(content=response.content)],
    }


def build_sales_graph() -> StateGraph:
    graph = StateGraph(SalesAgentState)

    graph.add_node("parse_inquiry", parse_inquiry_node)
    graph.add_node("check_production", check_production_feasibility_node)
    graph.add_node("generate_quote", generate_quote_node)

    graph.set_entry_point("parse_inquiry")
    graph.add_edge("parse_inquiry", "check_production")

    graph.add_conditional_edges(
        "check_production",
        lambda s: "generate_quote" if s.get("production_feasibility") else END,
        {"generate_quote": "generate_quote", END: END},
    )
    graph.add_edge("generate_quote", END)

    return graph.compile()


sales_graph = build_sales_graph()


async def run_sales_agent(
    inquiry_text: str,
    customer_name: str = "",
    customer_email: str = "",
    production_feasibility: dict = None,
    pricing: dict = None,
    order_items: list = None,
) -> SalesAgentState:
    initial_state = SalesAgentState(
        messages=[],
        inquiry_text=inquiry_text,
        customer_name=customer_name,
        customer_email=customer_email,
        order_items=order_items or [],
        production_feasibility=production_feasibility,
        pricing=pricing,
        draft_email=None,
        action_required="NONE",
        thread_id=None,
        error=None,
    )
    result = await sales_graph.ainvoke(initial_state)
    return result
