"""
Production Planning Agent - LangGraph implementation.

Flow:
  1. assess_feasibility  — run 3D cutting stock solver per material,
                           identify procurement shortfalls
  2. schedule_production — schedule all operations respecting machine
                           and worker capacity (shared resource pool)
  3. summarize_for_sales — LLM summary for Sales Agent
"""
from __future__ import annotations

from datetime import date
from typing import TypedDict, Annotated, Optional

from langgraph.graph import StateGraph, END
from langgraph.graph.message import add_messages
from langchain_core.messages import HumanMessage, AIMessage, SystemMessage

from app.agents.base_agent import get_llm, COMPANY_CONTEXT
from app.services.cutting_stock import solve_order
from app.services.production_scheduler import (
    schedule_jobs, JobRequest, OperationSpec,
)


class ProductionAgentState(TypedDict):
    messages: Annotated[list, add_messages]
    # ── Inputs ──────────────────────────────────────────────────────────
    # [{product_id, bom_id, quantity, bom_items, operations}]
    order_items: list[dict]
    inventory: list[dict]
    machines: list[dict]
    worker_roles: list[dict]
    requested_delivery_date: Optional[str]
    # ── Outputs ─────────────────────────────────────────────────────────
    cutting_plans: list[dict]       # per-material cutting plans
    schedule: Optional[dict]        # full multi-job schedule
    feasible: bool
    earliest_delivery_date: Optional[str]
    procurement_needed: list[dict]  # [{material_name, shortfall_cft, ...}]
    action_required: str
    error: Optional[str]


PRODUCTION_SYSTEM_PROMPT = f"""
{COMPANY_CONTEXT}

You are the Production Planning Agent. Your responsibilities:
1. Run the 3D cutting stock solver to determine exact stock consumption and waste
2. Identify material shortfalls and raise procurement requests
3. Schedule all operations respecting machine and worker capacity
4. Account for seasoning time (calendar days, blocks that batch)
5. Provide realistic delivery timelines to the Sales Agent

Key constraints:
- Shift: 9 AM to 6 PM, Monday to Saturday (9 hours/day)
- Seasoning blocks the specific batch — other jobs can continue in parallel
- Each BoM has its own operation sequence
- Machine and worker availability must both be checked
- Always add a 1-day QC buffer to the committed delivery date

Be precise and data-driven. Flag any assumptions clearly.
"""


# ── Node 1: Cutting stock + material feasibility ───────────────────────────

def assess_feasibility_node(state: ProductionAgentState) -> ProductionAgentState:
    all_cutting_plans: list[dict] = []
    all_procurement_needed: list[dict] = []

    for item in state.get("order_items", []):
        bom_items = item.get("bom_items", [])
        quantity = item.get("quantity", 1)
        bom_id = item.get("bom_id", "")

        result = solve_order(
            bom_items=bom_items,
            inventory=state.get("inventory", []),
            quantity=quantity,
        )

        all_cutting_plans.append({
            "bom_id": bom_id,
            "product_id": item.get("product_id", ""),
            "quantity": quantity,
            "feasible": result["feasible"],
            "per_material": result["per_material"],
        })

        for proc in result.get("procurement_needed", []):
            # Avoid duplicates across order items
            existing = next(
                (p for p in all_procurement_needed if p["material_name"]
                 == proc["material_name"]),
                None,
            )
            if existing:
                existing["shortfall_cft"] = round(
                    existing["shortfall_cft"] + proc.get("shortfall_cft", 0), 4
                )
            else:
                all_procurement_needed.append({
                    "material_name": proc["material_name"],
                    "shortfall_cft": proc.get("shortfall_cft", 0),
                    "shortfall_boards": proc.get("shortfall_boards", 0),
                    "reason": proc.get("reason", ""),
                    "bom_id": bom_id,
                    "order_item_ref": item.get("product_id", ""),
                })

    overall_feasible = len(all_procurement_needed) == 0

    summary_lines = []
    for plan in all_cutting_plans:
        for mat, mp in plan.get("per_material", {}).items():
            p = mp.get("plan") or {}
            summary_lines.append(
                f"  {mat}: {p.get('boards_used', '?')} boards, "
                f"{p.get('waste_pct', '?')}% waste, "
                f"{p.get('total_stock_cft', '?')} CFT required"
            )

    msg = (
        f"Cutting stock assessment complete.\n"
        f"Overall feasible: {overall_feasible}\n"
        f"Procurement needed: {len(all_procurement_needed)} material(s)\n"
        + "\n".join(summary_lines)
    )

    return {
        **state,
        "cutting_plans": all_cutting_plans,
        "procurement_needed": all_procurement_needed,
        "feasible": overall_feasible,
        "messages": state["messages"] + [AIMessage(content=msg)],
    }


# ── Node 2: Production scheduling ─────────────────────────────────────────

def schedule_production_node(state: ProductionAgentState) -> ProductionAgentState:
    machine_capacity: dict[str, float] = {
        m["machine_type"]: m["capacity_hours_per_day"]
        for m in state.get("machines", [])
    }
    worker_capacity: dict[str, float] = {
        w["role_name"]: w["count"] * w["hours_per_day"]
        for w in state.get("worker_roles", [])
    }

    start = date.today()
    job_requests: list[JobRequest] = []

    for idx, item in enumerate(state.get("order_items", [])):
        ops_raw = item.get("operations", [])
        if not ops_raw:
            continue

        op_specs = [
            OperationSpec(
                sequence=op["sequence"],
                operation_name=op["operation_name"],
                operation_type=op["operation_type"],
                machine_type=op.get("machine_type_required") or None,
                worker_role=op.get("worker_role_required") or None,
                time_per_unit_hours=float(op.get("time_per_unit_hours", 0)),
                is_seasoning=bool(op.get("is_seasoning", False)),
                seasoning_days=int(op.get("seasoning_days") or 0),
            )
            for op in ops_raw
        ]

        job_requests.append(JobRequest(
            job_id=item.get("bom_id") or f"job_{idx}",
            bom_id=item.get("bom_id", ""),
            product_id=item.get("product_id", ""),
            quantity=item.get("quantity", 1),
            operations=op_specs,
            priority=idx,
            earliest_start=start,
        ))

    schedules = schedule_jobs(
        jobs=job_requests,
        machine_capacity=machine_capacity,
        worker_capacity=worker_capacity,
        start_date=start,
    )

    # Serialise to plain dicts
    schedule_dicts = [
        {
            "job_id": s.job_id,
            "bom_id": s.bom_id,
            "product_id": s.product_id,
            "quantity": s.quantity,
            "planned_start": s.planned_start,
            "planned_end": s.planned_end,
            "total_calendar_days": s.total_calendar_days,
            "steps": [
                {
                    "sequence": st.sequence,
                    "operation_name": st.operation_name,
                    "operation_type": st.operation_type,
                    "start_date": st.start_date,
                    "end_date": st.end_date,
                    "duration_days": st.duration_days,
                    "total_hours": st.total_hours,
                    "machine_type": st.machine_type,
                    "worker_role": st.worker_role,
                    "is_seasoning": st.is_seasoning,
                    "note": st.note,
                }
                for st in s.steps
            ],
        }
        for s in schedules
    ]

    # Earliest delivery = latest planned_end across all jobs + 1 QC day
    end_dates = [s.planned_end for s in schedules]
    if end_dates:
        from app.services.production_scheduler import add_working_days
        latest = max(end_dates)
        latest_date = date.fromisoformat(latest)
        delivery_date = str(add_working_days(latest_date, 1))  # +1 QC buffer
    else:
        delivery_date = str(start)

    msg = (
        f"Production schedule computed for {len(schedules)} job(s).\n"
        f"Earliest delivery (incl. QC buffer): {delivery_date}"
    )

    return {
        **state,
        "schedule": {"jobs": schedule_dicts},
        "earliest_delivery_date": delivery_date,
        "action_required": "DONE",
        "messages": state["messages"] + [AIMessage(content=msg)],
    }


# ── Node 3: LLM summary for Sales ─────────────────────────────────────────

def summarize_for_sales_node(state: ProductionAgentState) -> ProductionAgentState:
    llm = get_llm()

    # Build a compact cutting plan summary
    cutting_summary = []
    for plan in state.get("cutting_plans", []):
        for mat, mp in plan.get("per_material", {}).items():
            p = mp.get("plan") or {}
            cutting_summary.append(
                f"{mat}: {p.get('boards_used', '?')} boards, "
                f"{p.get('waste_pct', '?')}% waste, "
                f"{p.get('total_stock_cft', '?')} CFT"
            )

    messages = [
        SystemMessage(content=PRODUCTION_SYSTEM_PROMPT),
        HumanMessage(content=f"""
Summarize the production feasibility assessment for the Sales Agent.

Overall feasible: {state['feasible']}
Earliest delivery date: {state.get('earliest_delivery_date')}
Procurement needed: {state.get('procurement_needed')}
Cutting stock summary: {cutting_summary}
Schedule: {[
            f"Job {s['job_id']}: {s['planned_start']} → {s['planned_end']} ({s['total_calendar_days']} days)"
            for s in (state.get('schedule') or {}).get('jobs', [])
        ]}

Provide a concise summary for Sales:
- Can we deliver? By when?
- What materials need procurement and estimated lead time impact?
- Any production risks or caveats?
"""),
    ]
    response = llm.invoke(messages)
    return {
        **state,
        "messages": state["messages"] + [AIMessage(content=response.content)],
    }


# ── Graph ──────────────────────────────────────────────────────────────────

def build_production_graph() -> StateGraph:
    graph = StateGraph(ProductionAgentState)
    graph.add_node("assess_feasibility", assess_feasibility_node)
    graph.add_node("schedule_production", schedule_production_node)
    graph.add_node("summarize_for_sales", summarize_for_sales_node)
    graph.set_entry_point("assess_feasibility")
    graph.add_edge("assess_feasibility", "schedule_production")
    graph.add_edge("schedule_production", "summarize_for_sales")
    graph.add_edge("summarize_for_sales", END)
    return graph.compile()


production_graph = build_production_graph()


async def run_production_agent(
    order_items: list[dict],
    inventory: list[dict],
    machines: list[dict],
    worker_roles: list[dict],
    requested_delivery_date: str = None,
) -> ProductionAgentState:
    initial_state = ProductionAgentState(
        messages=[],
        order_items=order_items,
        inventory=inventory,
        machines=machines,
        worker_roles=worker_roles,
        requested_delivery_date=requested_delivery_date,
        cutting_plans=[],
        schedule=None,
        feasible=False,
        earliest_delivery_date=None,
        procurement_needed=[],
        action_required="NONE",
        error=None,
    )
    return await production_graph.ainvoke(initial_state)
