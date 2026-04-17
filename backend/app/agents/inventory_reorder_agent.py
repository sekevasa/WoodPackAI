"""
Inventory Reorder Agent — Workflow 5: Inventory Reorder & Cutting Stock Planning.

Flow:
  1. check_reorder_levels  — deterministic: find materials below reorder threshold
  2. plan_conversions      — deterministic: run cutting stock solver for available stock
  3. identify_procurement  — deterministic: what needs buying vs converting
  4. draft_procurement_plan — LLM summarises the plan for human approval
"""
from __future__ import annotations
from typing import TypedDict, Annotated, Optional
from langgraph.graph import StateGraph, END
from langgraph.graph.message import add_messages
from langchain_core.messages import HumanMessage, AIMessage, SystemMessage
from app.agents.base_agent import get_llm, COMPANY_CONTEXT


class InventoryReorderState(TypedDict):
    messages: Annotated[list, add_messages]
    # ── Inputs ──────────────────────────────────────────────────────────
    inventory: list[dict]             # current inventory snapshot
    reorder_levels: dict              # {material_name: min_qty}
    pending_orders: list[dict]        # upcoming sales orders needing material
    knowledge_context: Optional[str]
    # ── Outputs ─────────────────────────────────────────────────────────
    below_reorder: list[dict]         # materials below threshold
    conversion_plans: list[dict]      # cutting stock plans for available stock
    procurement_needed: list[dict]    # materials that must be purchased
    plan_summary: Optional[str]       # LLM human-readable summary
    action_required: str
    error: Optional[str]


def check_reorder_levels_node(state: InventoryReorderState) -> InventoryReorderState:
    """Deterministic: identify materials below reorder level."""
    reorder = state.get("reorder_levels") or {}
    inventory = state.get("inventory") or []

    inv_map = {}
    for item in inventory:
        name = item.get("material_name", "")
        inv_map[name] = inv_map.get(
            name, 0) + item.get("quantity_available", 0)

    below = []
    for mat_name, min_qty in reorder.items():
        current = inv_map.get(mat_name, 0)
        if current < min_qty:
            below.append({
                "material_name": mat_name,
                "current_qty": current,
                "reorder_level": min_qty,
                "shortfall": round(min_qty - current, 4),
            })

    msg = f"Reorder check: {len(below)} material(s) below threshold." if below else "All materials above reorder levels."

    return {
        **state,
        "below_reorder": below,
        "messages": state["messages"] + [AIMessage(content=msg)],
    }


def plan_conversions_node(state: InventoryReorderState) -> InventoryReorderState:
    """
    Deterministic: for each material below reorder, check if we can convert
    existing larger stock (e.g. logs → timber) using the cutting stock solver.
    """
    from app.services.cutting_stock import solve_order

    below = state.get("below_reorder") or []
    inventory = state.get("inventory") or []
    conversion_plans = []

    for item in below:
        mat_name = item["material_name"]
        needed_qty = item["shortfall"]

        # Build a synthetic BOM item for the cutting stock solver
        bom_items = [{
            "material_name": mat_name,
            "quantity": needed_qty,
            "unit": "CFT",
            "req_length_mm": None,
            "req_width_mm": None,
            "req_thickness_mm": None,
        }]

        try:
            result = solve_order(
                bom_items=bom_items,
                inventory=inventory,
                quantity=1,
            )
            conversion_plans.append({
                "material_name": mat_name,
                "needed_qty": needed_qty,
                "feasible_from_stock": result.get("feasible", False),
                "plan": result.get("per_material", {}).get(mat_name, {}),
                "procurement_needed": result.get("procurement_needed", []),
            })
        except Exception as e:
            conversion_plans.append({
                "material_name": mat_name,
                "needed_qty": needed_qty,
                "feasible_from_stock": False,
                "error": str(e),
                "procurement_needed": [{"material_name": mat_name, "shortfall_cft": needed_qty}],
            })

    return {
        **state,
        "conversion_plans": conversion_plans,
        "messages": state["messages"] + [
            AIMessage(
                content=f"Conversion planning complete for {len(conversion_plans)} material(s).")
        ],
    }


def identify_procurement_node(state: InventoryReorderState) -> InventoryReorderState:
    """Deterministic: separate what can be converted from stock vs what must be procured."""
    plans = state.get("conversion_plans") or []
    procurement_needed = []

    for plan in plans:
        if not plan.get("feasible_from_stock"):
            for proc in plan.get("procurement_needed", []):
                existing = next(
                    (p for p in procurement_needed if p["material_name"]
                     == proc["material_name"]),
                    None
                )
                if existing:
                    existing["shortfall_cft"] = round(
                        existing["shortfall_cft"] +
                        proc.get("shortfall_cft", 0), 4
                    )
                else:
                    procurement_needed.append({
                        "material_name": proc["material_name"],
                        "shortfall_cft": proc.get("shortfall_cft", plan.get("needed_qty", 0)),
                        "unit": "CFT",
                        "reason": "Below reorder level, insufficient stock for conversion",
                    })

    return {
        **state,
        "procurement_needed": procurement_needed,
        "messages": state["messages"] + [
            AIMessage(
                content=f"{len(procurement_needed)} material(s) require procurement.")
        ],
    }


def draft_procurement_plan_node(state: InventoryReorderState) -> InventoryReorderState:
    """LLM summarises the reorder plan for human review and approval."""
    llm = get_llm(temperature=0.2)

    below = state.get("below_reorder") or []
    plans = state.get("conversion_plans") or []
    procurement = state.get("procurement_needed") or []

    if not below:
        return {
            **state,
            "plan_summary": "All inventory levels are healthy. No action required.",
            "action_required": "DONE",
            "messages": state["messages"] + [AIMessage(content="No reorder action needed.")],
        }

    response = llm.invoke([
        SystemMessage(content=f"""{COMPANY_CONTEXT}
{state.get('knowledge_context') or ''}
You are summarising an inventory reorder plan for the operations manager."""),
        HumanMessage(content=f"""Summarise this inventory reorder situation clearly.

Materials below reorder level:
{below}

Conversion plans (from existing stock):
{plans}

Materials requiring procurement:
{procurement}

Pending sales orders context:
{state.get('pending_orders') or 'None provided.'}

Write a clear action plan (bullet points) covering:
- What needs to be procured and approximate quantities
- What can be converted from existing stock
- Priority order (most urgent first)
- Any risks or notes for the operations team
Keep it concise and actionable."""),
    ])

    return {
        **state,
        "plan_summary": response.content,
        "action_required": "AWAIT_APPROVAL",
        "messages": state["messages"] + [AIMessage(content="Procurement plan drafted for review.")],
    }


def build_inventory_reorder_graph() -> StateGraph:
    graph = StateGraph(InventoryReorderState)
    graph.add_node("check_reorder", check_reorder_levels_node)
    graph.add_node("plan_conversions", plan_conversions_node)
    graph.add_node("identify_procurement", identify_procurement_node)
    graph.add_node("draft_plan", draft_procurement_plan_node)
    graph.set_entry_point("check_reorder")
    graph.add_edge("check_reorder", "plan_conversions")
    graph.add_edge("plan_conversions", "identify_procurement")
    graph.add_edge("identify_procurement", "draft_plan")
    graph.add_edge("draft_plan", END)
    return graph.compile()


inventory_reorder_graph = build_inventory_reorder_graph()


async def run_inventory_reorder_agent(
    inventory: list,
    reorder_levels: dict,
    pending_orders: list = None,
    knowledge_context: str = None,
) -> InventoryReorderState:
    initial = InventoryReorderState(
        messages=[],
        inventory=inventory,
        reorder_levels=reorder_levels,
        pending_orders=pending_orders or [],
        knowledge_context=knowledge_context,
        below_reorder=[],
        conversion_plans=[],
        procurement_needed=[],
        plan_summary=None,
        action_required="NONE",
        error=None,
    )
    return await inventory_reorder_graph.ainvoke(initial)
