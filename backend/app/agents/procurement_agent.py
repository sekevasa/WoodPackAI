"""
Procurement Agent - LangGraph implementation.
Handles: supplier selection, PO drafting, email drafts to suppliers,
lead time tracking, material shortfall resolution.
"""
from typing import TypedDict, Annotated, Optional
from langgraph.graph import StateGraph, END
from langgraph.graph.message import add_messages
from langchain_core.messages import HumanMessage, AIMessage, SystemMessage
from app.agents.base_agent import get_llm, COMPANY_CONTEXT


class ProcurementAgentState(TypedDict):
    messages: Annotated[list, add_messages]
    # Input
    # [{material_name, shortfall_qty, unit, specs}]
    procurement_requests: list[dict]
    suppliers: list[dict]              # supplier master with material mappings
    # open POs that might cover the shortfall
    existing_pos: list[dict]
    # Output
    # [{supplier, material, qty, price, lead_time}]
    recommended_pos: list[dict]
    draft_emails: list[dict]           # [{to, subject, body, supplier_id}]
    earliest_material_date: Optional[str]
    action_required: str
    error: Optional[str]


PROCUREMENT_SYSTEM_PROMPT = f"""
{COMPANY_CONTEXT}

You are the Procurement Agent. Your responsibilities:
1. Identify the best supplier for each material shortfall
2. Consider: price, lead time, heat treatment availability, preferred supplier status
3. Draft professional purchase order emails to suppliers
4. Track open POs and check if existing orders can cover shortfalls
5. Communicate expected material arrival dates to Production Planning Agent

When selecting suppliers:
- Prefer preferred suppliers unless price difference > 15%
- Always check if heat treatment is required (for export pallets)
- Include full material specs in PO: species, grade, dimensions, moisture content requirements
- Standard payment terms: 30 days credit for preferred suppliers, advance for new suppliers

All PO emails must be drafted for human approval before sending.
"""


def check_existing_pos_node(state: ProcurementAgentState) -> ProcurementAgentState:
    """Check if existing open POs can cover any of the shortfalls."""
    covered = []
    still_needed = []

    for req in state.get("procurement_requests", []):
        mat = req["material_name"]
        needed = req["shortfall_qty"]

        # Check open POs
        po_qty = sum(
            po["quantity"] for po in state.get("existing_pos", [])
            if po.get("material_name") == mat and po.get("status") in ("SENT", "ACKNOWLEDGED")
        )

        if po_qty >= needed:
            covered.append({**req, "covered_by_po": True, "po_qty": po_qty})
        else:
            remaining = needed - po_qty
            still_needed.append(
                {**req, "shortfall_qty": remaining, "covered_by_po": False})

    return {
        **state,
        "procurement_requests": still_needed,
        "messages": state["messages"] + [
            AIMessage(
                content=f"PO check: {len(covered)} items covered by existing POs, {len(still_needed)} still needed.")
        ],
    }


def select_suppliers_node(state: ProcurementAgentState) -> ProcurementAgentState:
    """Select best supplier for each material request."""
    recommended = []

    for req in state.get("procurement_requests", []):
        mat = req["material_name"]
        needed_qty = req["shortfall_qty"]

        # Find suppliers that carry this material
        matching = [
            s for s in state.get("suppliers", [])
            if any(m["material_name"] == mat for m in s.get("materials", []))
        ]

        if not matching:
            recommended.append({
                **req,
                "supplier": None,
                "note": f"No supplier found for {mat}. Manual sourcing required.",
            })
            continue

        # Score: preferred > price > lead time
        def score(supplier):
            mat_info = next((m for m in supplier.get(
                "materials", []) if m["material_name"] == mat), {})
            return (
                -int(supplier.get("is_preferred", False)),  # preferred first
                mat_info.get("unit_price", 9999),
                mat_info.get("lead_time_days", 99),
            )

        best = sorted(matching, key=score)[0]
        mat_info = next((m for m in best.get("materials", [])
                        if m["material_name"] == mat), {})

        recommended.append({
            "material_name": mat,
            "quantity": needed_qty,
            "unit": req.get("unit", "CFT"),
            "supplier_id": best.get("id"),
            "supplier_name": best.get("name"),
            "supplier_email": best.get("email"),
            "unit_price": mat_info.get("unit_price", 0),
            "total_price": round(needed_qty * mat_info.get("unit_price", 0), 2),
            "lead_time_days": mat_info.get("lead_time_days", 7),
            "heat_treatment_available": mat_info.get("heat_treatment_available", False),
            "specs": req.get("specs", {}),
        })

    return {
        **state,
        "recommended_pos": recommended,
        "messages": state["messages"] + [
            AIMessage(
                content=f"Supplier selection complete for {len(recommended)} items.")
        ],
    }


def draft_po_emails_node(state: ProcurementAgentState) -> ProcurementAgentState:
    """Draft PO emails for each recommended purchase."""
    llm = get_llm()
    drafts = []

    for po in state.get("recommended_pos", []):
        if not po.get("supplier_email"):
            continue

        messages = [
            SystemMessage(content=PROCUREMENT_SYSTEM_PROMPT),
            HumanMessage(content=f"""
Draft a professional Purchase Order email to the supplier.

Supplier: {po['supplier_name']}
Material: {po['material_name']}
Quantity: {po['quantity']} {po['unit']}
Unit Price: INR {po['unit_price']}
Total: INR {po['total_price']}
Lead Time Required: As soon as possible
Heat Treatment Required: {po.get('specs', {}).get('heat_treatment_required', False)}
Specs: {po.get('specs', {})}

Include:
- PO reference (use placeholder [PO_NUMBER])
- Full material specifications
- Required delivery date (use placeholder [DELIVERY_DATE])
- Payment terms
- Quality requirements
- Contact details placeholder

This is a DRAFT for human review before sending.
"""),
        ]
        response = llm.invoke(messages)
        drafts.append({
            "supplier_id": po.get("supplier_id"),
            "supplier_name": po.get("supplier_name"),
            "to_email": po.get("supplier_email"),
            "subject": f"Purchase Order - {po['material_name']} - [PO_NUMBER]",
            "body": response.content,
            "material_name": po["material_name"],
            "quantity": po["quantity"],
            "unit": po["unit"],
        })

    # Compute earliest material date
    from datetime import date, timedelta
    max_lead = max((po.get("lead_time_days", 7)
                   for po in state.get("recommended_pos", [])), default=7)
    earliest = str(date.today() + timedelta(days=max_lead))

    return {
        **state,
        "draft_emails": drafts,
        "earliest_material_date": earliest,
        "action_required": "AWAIT_APPROVAL",
        "messages": state["messages"] + [
            AIMessage(
                content=f"Drafted {len(drafts)} PO emails. Earliest material arrival: {earliest}. Awaiting human approval.")
        ],
    }


def build_procurement_graph() -> StateGraph:
    graph = StateGraph(ProcurementAgentState)

    graph.add_node("check_existing_pos", check_existing_pos_node)
    graph.add_node("select_suppliers", select_suppliers_node)
    graph.add_node("draft_po_emails", draft_po_emails_node)

    graph.set_entry_point("check_existing_pos")
    graph.add_edge("check_existing_pos", "select_suppliers")
    graph.add_edge("select_suppliers", "draft_po_emails")
    graph.add_edge("draft_po_emails", END)

    return graph.compile()


procurement_graph = build_procurement_graph()


async def run_procurement_agent(
    procurement_requests: list[dict],
    suppliers: list[dict],
    existing_pos: list[dict] = None,
) -> ProcurementAgentState:
    initial_state = ProcurementAgentState(
        messages=[],
        procurement_requests=procurement_requests,
        suppliers=suppliers,
        existing_pos=existing_pos or [],
        recommended_pos=[],
        draft_emails=[],
        earliest_material_date=None,
        action_required="NONE",
        error=None,
    )
    result = await procurement_graph.ainvoke(initial_state)
    return result
