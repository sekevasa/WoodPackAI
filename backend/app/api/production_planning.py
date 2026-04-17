"""
Production Planning API

Standalone endpoints to:
  - Run the 3D cutting stock solver for a given order + inventory
  - Run the production scheduler for a set of jobs
  - Get a full production plan (cutting + schedule) for a sales order
"""
from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.auth import get_current_user
from app.models.master import BOMItem, BOMOperation, Material, Machine, WorkerRole, Customer
from app.models.inventory import Inventory
from app.models.orders import SalesOrder, SalesOrderItem
from app.services.cutting_stock import solve_order, RequiredPiece, StockBoard, solve
from app.services.production_scheduler import (
    schedule_jobs, JobRequest, OperationSpec,
    add_working_days, is_working_day,
)

router = APIRouter(prefix="/production-planning", tags=["production-planning"])


# ── Schemas ────────────────────────────────────────────────────────────────

class CuttingStockRequest(BaseModel):
    """Ad-hoc cutting stock solve — supply pieces and stock directly."""
    pieces: list[dict]   # [{piece_id, material_name, length_mm, width_mm, thickness_mm, quantity, tolerance_pct}]
    # {material_name, length_mm, width_mm, thickness_mm, available_qty, unit}
    stock: dict
    kerf_mm: float = 3.0


class OrderCuttingRequest(BaseModel):
    """Solve cutting stock for a BOM + quantity against live inventory."""
    bom_id: str
    quantity: int
    kerf_mm: float = 3.0


class ScheduleRequest(BaseModel):
    """Schedule a list of jobs against current machine/worker capacity."""
    jobs: list[dict]   # [{job_id, bom_id, product_id, quantity, priority?}]
    start_date: Optional[str] = None   # ISO date, defaults to today


class FullPlanRequest(BaseModel):
    """Full plan: cutting stock + schedule for a sales order."""
    sales_order_id: str
    start_date: Optional[str] = None


class AllOrdersPlanRequest(BaseModel):
    """Day-wise production plan for all active orders, respecting priority."""
    start_date: Optional[str] = None
    include_statuses: Optional[list[str]] = None


# ── Cutting stock (ad-hoc) ─────────────────────────────────────────────────

@router.post("/cutting-stock/solve")
async def solve_cutting_stock_adhoc(
    req: CuttingStockRequest,
    user: dict = Depends(get_current_user),
):
    """
    Solve cutting stock for explicitly provided pieces and stock.
    Useful for what-if analysis without touching the DB.
    """
    pieces = [
        RequiredPiece(
            piece_id=p["piece_id"],
            material_name=p["material_name"],
            length_mm=float(p["length_mm"]),
            width_mm=float(p["width_mm"]),
            thickness_mm=float(p["thickness_mm"]),
            quantity=int(p["quantity"]),
            tolerance_pct=float(p.get("tolerance_pct", 2.0)),
        )
        for p in req.pieces
    ]
    stock = StockBoard(
        material_name=req.stock["material_name"],
        length_mm=float(req.stock["length_mm"]),
        width_mm=float(req.stock["width_mm"]),
        thickness_mm=float(req.stock["thickness_mm"]),
        available_qty=float(req.stock.get("available_qty", 0)),
        unit=req.stock.get("unit", "CFT"),
    )
    plan = solve(pieces, stock, kerf_mm=req.kerf_mm)
    return {
        "feasible": plan.feasible,
        "message": plan.message,
        "boards_used": plan.boards_used,
        "total_stock_cft": plan.total_stock_cft,
        "total_piece_cft": plan.total_piece_cft,
        "waste_pct": plan.waste_pct,
        "shortfall_cft": plan.shortfall_cft,
        "shortfall_boards": plan.shortfall_boards,
        "board_layouts": plan.board_layouts,
        "piece_summary": plan.piece_summary,
    }


# ── Cutting stock for a BOM ────────────────────────────────────────────────

@router.post("/cutting-stock/bom")
async def solve_cutting_stock_for_bom(
    req: OrderCuttingRequest,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Solve cutting stock for a BOM at a given quantity against live inventory.
    Returns per-material cutting plans and procurement shortfalls.
    """
    # Load BOM items with material dimensions
    items_result = await db.execute(
        select(BOMItem, Material)
        .join(Material, BOMItem.material_id == Material.id)
        .where(BOMItem.bom_id == req.bom_id)
    )
    bom_rows = items_result.all()
    if not bom_rows:
        raise HTTPException(404, f"BOM {req.bom_id} not found or has no items")

    bom_items = [
        {
            "material_name": mat.name,
            "quantity": item.quantity,
            "unit": item.unit,
            "req_length_mm": item.req_length_mm or mat.length_mm,
            "req_width_mm": item.req_width_mm or mat.width_mm,
            "req_thickness_mm": item.req_thickness_mm or mat.thickness_mm,
            "tolerance_pct": item.tolerance_pct or 2.0,
            "cost_per_unit": mat.cost_per_unit,
        }
        for item, mat in bom_rows
    ]

    # Load inventory with material dimensions
    inv_result = await db.execute(
        select(Inventory, Material)
        .join(Material, Inventory.material_id == Material.id)
    )
    inventory = [
        {
            "material_name": mat.name,
            "quantity_available": inv.quantity_available,
            "quantity_reserved": inv.quantity_reserved,
            "quantity_in_seasoning": inv.quantity_in_seasoning,
            "unit": inv.unit,
            "length_mm": mat.length_mm,
            "width_mm": mat.width_mm,
            "thickness_mm": mat.thickness_mm,
        }
        for inv, mat in inv_result.all()
    ]

    result = solve_order(
        bom_items=bom_items,
        inventory=inventory,
        quantity=req.quantity,
        kerf_mm=req.kerf_mm,
    )
    return result


# ── Schedule jobs ──────────────────────────────────────────────────────────

@router.post("/schedule")
async def schedule_production_jobs(
    req: ScheduleRequest,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Schedule a list of jobs (by bom_id + quantity) against current
    machine and worker capacity.
    """
    start = date.fromisoformat(
        req.start_date) if req.start_date else date.today()

    # Load machines and workers
    machines_result = await db.execute(select(Machine).where(Machine.is_active == True))
    workers_result = await db.execute(select(WorkerRole).where(WorkerRole.is_active == True))

    machine_capacity = {
        m.machine_type: m.capacity_hours_per_day for m in machines_result.scalars()}
    worker_capacity = {w.role_name: w.count *
                       w.hours_per_day for w in workers_result.scalars()}

    job_requests: list[JobRequest] = []
    for idx, job_dict in enumerate(req.jobs):
        bom_id = job_dict.get("bom_id", "")
        ops_result = await db.execute(
            select(BOMOperation)
            .where(BOMOperation.bom_id == bom_id)
            .order_by(BOMOperation.sequence)
        )
        ops = ops_result.scalars().all()
        if not ops:
            continue

        op_specs = [
            OperationSpec(
                sequence=op.sequence,
                operation_name=op.operation_name,
                operation_type=op.operation_type,
                machine_type=op.machine_type_required or None,
                worker_role=op.worker_role_required or None,
                time_per_unit_hours=op.time_per_unit_hours,
                is_seasoning=op.is_seasoning,
                seasoning_days=op.seasoning_days or 0,
            )
            for op in ops
        ]

        job_requests.append(JobRequest(
            job_id=job_dict.get("job_id") or f"job_{idx}",
            bom_id=bom_id,
            product_id=job_dict.get("product_id", ""),
            quantity=int(job_dict.get("quantity", 1)),
            operations=op_specs,
            priority=int(job_dict.get("priority", idx)),
            earliest_start=start,
        ))

    schedules = schedule_jobs(
        jobs=job_requests,
        machine_capacity=machine_capacity,
        worker_capacity=worker_capacity,
        start_date=start,
    )

    return {
        "start_date": str(start),
        "jobs": [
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
        ],
    }


# ── Full plan for a sales order ────────────────────────────────────────────

@router.post("/full-plan")
async def full_production_plan(
    req: FullPlanRequest,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Given a sales order ID, compute:
      1. Cutting stock plan per BOM item
      2. Production schedule
      3. Procurement shortfalls
      4. Committed delivery date estimate
    """
    start = date.fromisoformat(
        req.start_date) if req.start_date else date.today()

    # Load sales order + line items
    order = await db.get(SalesOrder, req.sales_order_id)
    if not order:
        raise HTTPException(404, "Sales order not found")

    items_result = await db.execute(
        select(SalesOrderItem).where(
            SalesOrderItem.order_id == req.sales_order_id)
    )
    line_items = items_result.scalars().all()
    if not line_items:
        raise HTTPException(400, "Sales order has no line items")

    # Load inventory
    inv_result = await db.execute(
        select(Inventory, Material)
        .join(Material, Inventory.material_id == Material.id)
    )
    inventory = [
        {
            "material_name": mat.name,
            "quantity_available": inv.quantity_available,
            "quantity_reserved": inv.quantity_reserved,
            "quantity_in_seasoning": inv.quantity_in_seasoning,
            "unit": inv.unit,
            "length_mm": mat.length_mm,
            "width_mm": mat.width_mm,
            "thickness_mm": mat.thickness_mm,
        }
        for inv, mat in inv_result.all()
    ]

    # Load machines and workers
    machines_result = await db.execute(select(Machine).where(Machine.is_active == True))
    workers_result = await db.execute(select(WorkerRole).where(WorkerRole.is_active == True))
    machine_capacity = {
        m.machine_type: m.capacity_hours_per_day for m in machines_result.scalars()}
    worker_capacity = {w.role_name: w.count *
                       w.hours_per_day for w in workers_result.scalars()}

    cutting_results = []
    all_procurement: list[dict] = {}
    job_requests: list[JobRequest] = []

    for li in line_items:
        if not li.bom_id:
            continue

        # BOM items
        bom_items_result = await db.execute(
            select(BOMItem, Material)
            .join(Material, BOMItem.material_id == Material.id)
            .where(BOMItem.bom_id == li.bom_id)
        )
        bom_items = [
            {
                "material_name": mat.name,
                "quantity": item.quantity,
                "unit": item.unit,
                "req_length_mm": item.req_length_mm or mat.length_mm,
                "req_width_mm": item.req_width_mm or mat.width_mm,
                "req_thickness_mm": item.req_thickness_mm or mat.thickness_mm,
                "tolerance_pct": item.tolerance_pct or 2.0,
            }
            for item, mat in bom_items_result.all()
        ]

        # Cutting stock
        cut_result = solve_order(
            bom_items=bom_items,
            inventory=inventory,
            quantity=li.quantity,
        )
        cutting_results.append({
            "line_item_id": li.id,
            "bom_id": li.bom_id,
            "quantity": li.quantity,
            **cut_result,
        })

        # Aggregate procurement
        for proc in cut_result.get("procurement_needed", []):
            mat = proc["material_name"]
            if mat in all_procurement:
                all_procurement[mat]["shortfall_cft"] += proc.get(
                    "shortfall_cft", 0)
            else:
                all_procurement[mat] = dict(proc)

        # BOM operations for scheduling
        ops_result = await db.execute(
            select(BOMOperation)
            .where(BOMOperation.bom_id == li.bom_id)
            .order_by(BOMOperation.sequence)
        )
        ops = ops_result.scalars().all()
        op_specs = [
            OperationSpec(
                sequence=op.sequence,
                operation_name=op.operation_name,
                operation_type=op.operation_type,
                machine_type=op.machine_type_required or None,
                worker_role=op.worker_role_required or None,
                time_per_unit_hours=op.time_per_unit_hours,
                is_seasoning=op.is_seasoning,
                seasoning_days=op.seasoning_days or 0,
            )
            for op in ops
        ]
        job_requests.append(JobRequest(
            job_id=li.id,
            bom_id=li.bom_id,
            product_id=str(li.product_id),
            quantity=li.quantity,
            operations=op_specs,
            earliest_start=start,
        ))

    # Schedule
    schedules = schedule_jobs(
        jobs=job_requests,
        machine_capacity=machine_capacity,
        worker_capacity=worker_capacity,
        start_date=start,
    )

    end_dates = [s.planned_end for s in schedules]
    if end_dates:
        latest = max(end_dates)
        delivery_date = str(add_working_days(date.fromisoformat(latest), 1))
    else:
        delivery_date = str(start)

    overall_feasible = all(cr["feasible"] for cr in cutting_results)

    return {
        "sales_order_id": req.sales_order_id,
        "order_number": order.order_number,
        "feasible": overall_feasible,
        "estimated_delivery_date": delivery_date,
        "procurement_needed": list(all_procurement.values()),
        "cutting_plans": cutting_results,
        "schedule": {
            "jobs": [
                {
                    "job_id": s.job_id,
                    "bom_id": s.bom_id,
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
        },
    }


# ── Day-wise plan for ALL active orders ───────────────────────────────────

@router.get("/plan")
async def get_all_orders_production_plan(
    start_date: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Compute a unified day-wise production plan for all active orders.

    Orders are scheduled in priority order (SalesOrder.priority ASC,
    then committed_delivery_date ASC).  All jobs share the same
    machine/worker resource pool so contention is modelled correctly.

    Returns per-order:
      - activity sequence (operation steps with start/end dates)
      - projected delivery date
      - feasibility flag
      - procurement shortfalls

    Also returns a day-wise calendar: for each working day, which
    operations are running and on which resources.
    """
    start = date.fromisoformat(start_date) if start_date else date.today()

    ACTIVE = ("CONFIRMED", "IN_PRODUCTION", "QUOTED", "NEGOTIATION")

    # Load orders sorted by priority then delivery date
    orders_result = await db.execute(
        select(SalesOrder, Customer)
        .join(Customer, SalesOrder.customer_id == Customer.id)
        .where(SalesOrder.status.in_(ACTIVE))
        .order_by(
            SalesOrder.priority.asc(),
            SalesOrder.committed_delivery_date.asc().nulls_last(),
            SalesOrder.requested_delivery_date.asc().nulls_last(),
            SalesOrder.created_at.asc(),
        )
    )
    orders = orders_result.all()

    # Load machines and workers
    machines_result = await db.execute(select(Machine).where(Machine.is_active == True))
    workers_result = await db.execute(select(WorkerRole).where(WorkerRole.is_active == True))
    machine_capacity = {
        m.machine_type: m.capacity_hours_per_day for m in machines_result.scalars()}
    worker_capacity = {w.role_name: w.count *
                       w.hours_per_day for w in workers_result.scalars()}

    # Load inventory
    inv_result = await db.execute(
        select(Inventory, Material).join(
            Material, Inventory.material_id == Material.id)
    )
    inventory = [
        {
            "material_name": mat.name,
            "quantity_available": inv.quantity_available,
            "quantity_reserved": inv.quantity_reserved,
            "quantity_in_seasoning": inv.quantity_in_seasoning,
            "unit": inv.unit,
            "length_mm": mat.length_mm,
            "width_mm": mat.width_mm,
            "thickness_mm": mat.thickness_mm,
        }
        for inv, mat in inv_result.all()
    ]

    # Build job requests for ALL orders together (shared resource pool)
    all_job_requests: list[JobRequest] = []
    order_meta: dict[str, dict] = {}   # job_id -> order info

    for order, customer in orders:
        items_result = await db.execute(
            select(SalesOrderItem).where(SalesOrderItem.order_id == order.id)
        )
        line_items = items_result.scalars().all()

        for li_idx, li in enumerate(line_items):
            if not li.bom_id:
                continue

            ops_result = await db.execute(
                select(BOMOperation)
                .where(BOMOperation.bom_id == li.bom_id)
                .order_by(BOMOperation.sequence)
            )
            ops = ops_result.scalars().all()
            if not ops:
                continue

            op_specs = [
                OperationSpec(
                    sequence=op.sequence,
                    operation_name=op.operation_name,
                    operation_type=op.operation_type,
                    machine_type=op.machine_type_required or None,
                    worker_role=op.worker_role_required or None,
                    time_per_unit_hours=op.time_per_unit_hours,
                    is_seasoning=op.is_seasoning,
                    seasoning_days=op.seasoning_days or 0,
                )
                for op in ops
            ]

            job_id = f"{order.id}__li{li_idx}"
            all_job_requests.append(JobRequest(
                job_id=job_id,
                bom_id=li.bom_id,
                product_id=str(li.product_id),
                quantity=li.quantity,
                operations=op_specs,
                priority=order.priority,
                earliest_start=start,
            ))
            order_meta[job_id] = {
                "order_id": order.id,
                "order_number": order.order_number,
                "customer": customer.name,
                "status": order.status,
                "priority": order.priority,
                "requested_delivery_date": str(order.requested_delivery_date or ""),
                "committed_delivery_date": str(order.committed_delivery_date or ""),
                "line_item_id": li.id,
                "bom_id": li.bom_id,
                "quantity": li.quantity,
            }

    # Schedule all jobs together
    schedules = schedule_jobs(
        jobs=all_job_requests,
        machine_capacity=machine_capacity,
        worker_capacity=worker_capacity,
        start_date=start,
    )

    # Group schedules back by order
    order_schedules: dict[str, list] = defaultdict(list)
    for s in schedules:
        meta = order_meta.get(s.job_id, {})
        order_id = meta.get("order_id", s.job_id)
        order_schedules[order_id].append((s, meta))

    # Compute cutting stock feasibility per order
    order_cutting: dict[str, dict] = {}
    for order, customer in orders:
        items_result = await db.execute(
            select(SalesOrderItem).where(SalesOrderItem.order_id == order.id)
        )
        line_items = items_result.scalars().all()
        all_procurement: dict[str, dict] = {}
        feasible = True
        for li in line_items:
            if not li.bom_id:
                continue
            bom_items_result = await db.execute(
                select(BOMItem, Material)
                .join(Material, BOMItem.material_id == Material.id)
                .where(BOMItem.bom_id == li.bom_id)
            )
            bom_items = [
                {
                    "material_name": mat.name,
                    "quantity": item.quantity,
                    "unit": item.unit,
                    "req_length_mm": item.req_length_mm or mat.length_mm,
                    "req_width_mm": item.req_width_mm or mat.width_mm,
                    "req_thickness_mm": item.req_thickness_mm or mat.thickness_mm,
                    "tolerance_pct": item.tolerance_pct or 2.0,
                }
                for item, mat in bom_items_result.all()
            ]
            cut = solve_order(bom_items=bom_items,
                              inventory=inventory, quantity=li.quantity)
            if not cut.get("feasible", True):
                feasible = False
            for proc in cut.get("procurement_needed", []):
                mat = proc["material_name"]
                if mat in all_procurement:
                    all_procurement[mat]["shortfall_cft"] += proc.get(
                        "shortfall_cft", 0)
                else:
                    all_procurement[mat] = dict(proc)
        order_cutting[order.id] = {
            "feasible": feasible,
            "procurement_needed": list(all_procurement.values()),
        }

    # Build per-order result
    order_results = []
    for order, customer in orders:
        jobs_for_order = order_schedules.get(order.id, [])
        if not jobs_for_order:
            continue

        # Projected delivery = last planned_end across all jobs + 1 working day
        last_end = max(s.planned_end for s, _ in jobs_for_order)
        projected_delivery = str(add_working_days(
            date.fromisoformat(last_end), 1))

        cutting_info = order_cutting.get(
            order.id, {"feasible": True, "procurement_needed": []})

        order_results.append({
            "order_id": order.id,
            "order_number": order.order_number,
            "customer": customer.name,
            "status": order.status,
            "priority": order.priority,
            "requested_delivery_date": str(order.requested_delivery_date or ""),
            "committed_delivery_date": str(order.committed_delivery_date or ""),
            "projected_delivery_date": projected_delivery,
            "on_time": (
                order.committed_delivery_date is None
                or date.fromisoformat(projected_delivery) <= order.committed_delivery_date
            ),
            "feasible": cutting_info["feasible"],
            "procurement_needed": cutting_info["procurement_needed"],
            "jobs": [
                {
                    "job_id": s.job_id,
                    "bom_id": s.bom_id,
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
                for s, _ in jobs_for_order
            ],
        })

    # Build day-wise calendar
    day_calendar: dict[str, list] = defaultdict(list)
    for s in schedules:
        meta = order_meta.get(s.job_id, {})
        for st in s.steps:
            if st.is_seasoning:
                continue
            # Enumerate each working day in the step's range
            step_start = date.fromisoformat(st.start_date)
            step_end = date.fromisoformat(st.end_date)
            d = step_start
            while d <= step_end:
                if is_working_day(d):
                    day_calendar[str(d)].append({
                        "order_number": meta.get("order_number", ""),
                        "customer": meta.get("customer", ""),
                        "operation": st.operation_name,
                        "operation_type": st.operation_type,
                        "machine_type": st.machine_type,
                        "worker_role": st.worker_role,
                        "hours": round(st.total_hours / max(st.duration_days, 1), 2),
                    })
                d += timedelta(days=1)

    return {
        "as_of": str(date.today()),
        "plan_start": str(start),
        "total_orders": len(order_results),
        "orders": order_results,
        "day_calendar": dict(sorted(day_calendar.items())),
    }


# ── Holistic Cutting Stock Plan ────────────────────────────────────────────

class HolisticPlanRequest(BaseModel):
    planning_days: int = 7
    kerf_mm: float = 3.0
    selected_piece_keys: list[str] = []
    # When non-empty, only plan for these BOM piece keys (user-selected demand)


@router.post("/holistic-cutting-plan")
async def holistic_cutting_plan(
    req: HolisticPlanRequest,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Holistic cutting stock plan for the next N days.

    1. Aggregates BOM requirements (standard + delivery BOM) across active orders.
    2. Classifies ALL inventory as BOM-ready (no ops needed) vs raw (needs processing).
    3. Deducts BOM-ready stock from demand first.
    4. Plans cutting of raw stock for remaining demand.
    5. Returns 3 what-if scenarios (min-ops, min-waste, balanced) with one recommended.

    Each scenario shows:
      - Which inventory to pick and how much
      - Operations per lot (HT, CUT_LENGTH, CUT_WIDTH, CUT_THICKNESS, PLANE)
      - Output BOM pieces produced with qty
      - Kerf waste CFT/% and size waste CFT/%
    """
    from app.services.holistic_cutting_planner import (
        BomTarget, InventoryLot, generate_scenarios, scenario_to_dict,
    )
    from app.models.pricing import CustomerProductMapping
    from app.models.master import BOM
    from datetime import date, timedelta

    horizon_end = date.today() + timedelta(days=req.planning_days)

    # ── Step 1: Load active orders within horizon ──────────────────────────
    orders_result = await db.execute(
        select(SalesOrder)
        .where(SalesOrder.status.in_(("CONFIRMED", "IN_PRODUCTION", "QUOTED", "NEGOTIATION")))
        .order_by(SalesOrder.priority.asc())
    )
    active_orders = [
        o for o in orders_result.scalars().all()
        if (o.committed_delivery_date is None or o.committed_delivery_date <= horizon_end)
        or (o.requested_delivery_date is None or o.requested_delivery_date <= horizon_end)
    ]

    # ── Step 2: Aggregate BOM targets ─────────────────────────────────────
    targets_map: dict[str, BomTarget] = {}

    for order in active_orders:
        items_result = await db.execute(
            select(SalesOrderItem).where(SalesOrderItem.order_id == order.id)
        )
        for li in items_result.scalars().all():
            bom_id = li.bom_id
            # Prefer delivery BOM
            if order.customer_id:
                mapping_result = await db.execute(
                    select(CustomerProductMapping).where(
                        CustomerProductMapping.customer_id == order.customer_id,
                        CustomerProductMapping.product_id == li.product_id,
                        CustomerProductMapping.is_active == True,
                    ).limit(1)
                )
                mapping = mapping_result.scalar_one_or_none()
                if mapping and mapping.delivery_bom_id:
                    bom_id = mapping.delivery_bom_id

            if not bom_id:
                continue

            bom_rows = (await db.execute(
                select(BOMItem, Material)
                .join(Material, BOMItem.material_id == Material.id)
                .where(BOMItem.bom_id == bom_id,
                       Material.material_type.in_(("TIMBER", "PLYWOOD")))
            )).all()

            for item, mat in bom_rows:
                l = item.req_length_mm or mat.length_mm
                w = item.req_width_mm or mat.width_mm
                t = item.req_thickness_mm or mat.thickness_mm
                if not (l and w and t):
                    continue
                ht = bool(mat.heat_treated)
                tol = float(item.tolerance_pct or 2.0)
                species = mat.species or mat.name.split(
                    "-")[0] if mat.name else ""
                key = f"{species}_{int(l)}x{int(w)}x{int(t)}{'_HT' if ht else ''}"
                qty = int(item.quantity) * li.quantity

                if key in targets_map:
                    targets_map[key].total_qty += qty
                    if order.id not in targets_map[key].source_orders:
                        targets_map[key].source_orders.append(order.id)
                else:
                    targets_map[key] = BomTarget(
                        piece_key=key,
                        material_name=mat.name,
                        species=species,
                        length_mm=float(l),
                        width_mm=float(w),
                        thickness_mm=float(t),
                        total_qty=qty,
                        heat_treatment_required=ht,
                        tolerance_pct=tol,
                        source_orders=[order.id],
                    )

    bom_targets = list(targets_map.values())

    # Keep all targets for the demand graph (returned to frontend)
    all_bom_targets = bom_targets

    # ── Step 2b: Compute available + projected qty per piece key ───────────
    from app.models.conversion_order import (
        ConversionOrder, ConversionOutputPiece,
    )
    from app.services.holistic_cutting_planner import (
        _dim_in_range, _species_match,
    )

    # Available: inventory matching each target's dimensions (BOM-ready stock)
    # Query ALL timber/plywood inventory and match by dimensions, not just bom_classification
    bom_inv_result = await db.execute(
        select(Inventory, Material)
        .join(Material, Inventory.material_id == Material.id)
        .where(
            Material.material_type.in_(("TIMBER", "PLYWOOD")),
            Material.is_active == True,
        )
    )
    available_map: dict[str, int] = {}  # piece_key -> available pieces
    for inv, mat in bom_inv_result.all():
        free_cft = max(0.0, inv.quantity_available - inv.quantity_reserved)
        if free_cft <= 0:
            continue
        vol_per_board = (
            float(mat.length_mm or 0) * float(mat.width_mm or 0) *
            float(mat.thickness_mm or 0) / 28_316_846.6
        )
        if vol_per_board <= 0:
            continue
        pieces = int(free_cft / vol_per_board)
        if pieces <= 0:
            continue
        mat_species = mat.species or (
            mat.name.split("-")[0] if mat.name else "")
        for t in all_bom_targets:
            if not _species_match(mat_species, t.species):
                continue
            if (
                _dim_in_range(float(mat.length_mm or 0), t.length_mm, t.tolerance_pct) and
                _dim_in_range(float(mat.width_mm or 0), t.width_mm, t.tolerance_pct) and
                _dim_in_range(float(mat.thickness_mm or 0),
                              t.thickness_mm, t.tolerance_pct)
            ):
                if t.heat_treatment_required and not mat.heat_treated:
                    continue
                available_map[t.piece_key] = available_map.get(
                    t.piece_key, 0) + pieces
                # Also persist classification
                if inv.bom_classification != "BOM_SIZE":
                    inv.bom_classification = "BOM_SIZE"
                break

    # Projected: BOM_SIZE/MATERIAL output pieces from OPEN/IN_PROGRESS conversion orders
    proj_result = await db.execute(
        select(ConversionOutputPiece)
        .join(ConversionOrder, ConversionOutputPiece.conversion_order_id == ConversionOrder.id)
        .where(
            ConversionOrder.status.in_(("OPEN", "IN_PROGRESS")),
            ConversionOutputPiece.classification.in_(("BOM_SIZE", "MATERIAL")),
            ConversionOutputPiece.added_to_inventory == False,
        )
    )
    projected_map: dict[str, int] = {}  # piece_key -> projected pieces
    for op in proj_result.scalars().all():
        actual = op.actual_qty if op.actual_qty is not None else op.qty
        if actual <= 0:
            continue
        # Match 1: by bom_piece_key if set
        if op.bom_piece_key and op.bom_piece_key in {t.piece_key for t in all_bom_targets}:
            projected_map[op.bom_piece_key] = projected_map.get(
                op.bom_piece_key, 0) + actual
            continue
        # Match 2: by dimensions (with wider tolerance for planed pieces)
        # 5% tolerance for projected pieces (planing reduces dims)
        proj_tolerance = 5.0
        for t in all_bom_targets:
            if (
                _dim_in_range(op.length_mm, t.length_mm, proj_tolerance) and
                _dim_in_range(op.width_mm, t.width_mm, proj_tolerance) and
                _dim_in_range(op.thickness_mm, t.thickness_mm, proj_tolerance)
            ):
                projected_map[t.piece_key] = projected_map.get(
                    t.piece_key, 0) + actual
                break

    # Build availability info per piece key
    piece_availability: dict[str, dict] = {}
    for t in all_bom_targets:
        avail = available_map.get(t.piece_key, 0)
        proj = projected_map.get(t.piece_key, 0)
        shortfall = max(0, t.total_qty - avail - proj)
        piece_availability[t.piece_key] = {
            "available_qty": avail,
            "projected_qty": proj,
            "shortfall": shortfall,
            "needs_plan": shortfall > 0,
        }

    # Persist any classification changes made during availability scan
    await db.commit()

    # Auto-select: only items with shortfall (required > available + projected)
    auto_selected_keys = [
        t.piece_key for t in all_bom_targets
        if piece_availability[t.piece_key]["needs_plan"]
    ]

    # Filter to user-selected items if specified, otherwise use auto-selected
    if req.selected_piece_keys:
        bom_targets = [
            t for t in bom_targets if t.piece_key in req.selected_piece_keys
        ]
    else:
        bom_targets = [
            t for t in bom_targets if t.piece_key in auto_selected_keys
        ]

    # ── Step 3: Load inventory — only MATERIAL-classified or unclassified ──
    # BOM_SIZE inventory is already ready for customer orders, skip it.
    # SCRAP is unusable. Only MATERIAL (or unclassified) can be converted.
    from sqlalchemy import or_
    inv_result = await db.execute(
        select(Inventory, Material)
        .join(Material, Inventory.material_id == Material.id)
        .where(Material.material_type.in_(("LOG", "TIMBER", "PLYWOOD")),
               Material.is_active == True,
               or_(
                   Inventory.bom_classification.is_(None),
                   Inventory.bom_classification == "",
                   Inventory.bom_classification == "MATERIAL",
        ))
    )
    inventory_lots: list[InventoryLot] = []
    for inv, mat in inv_result.all():
        free = max(0.0, inv.quantity_available - inv.quantity_reserved)
        if free <= 0:
            continue
        inventory_lots.append(InventoryLot(
            inventory_id=inv.id,
            material_id=mat.id,
            material_name=mat.name,
            species=mat.species or mat.name.split("-")[0] if mat.name else "",
            length_mm=float(mat.length_mm or 3000),
            width_mm=float(mat.width_mm or 300),
            thickness_mm=float(mat.thickness_mm or 100),
            heat_treated=bool(mat.heat_treated),
            free_qty_cft=float(free),
            unit=inv.unit,
            material_type=mat.material_type,
        ))

    # ── Step 4: Generate scenarios ─────────────────────────────────────────
    scenarios = generate_scenarios(
        bom_targets=bom_targets,
        inventory_lots=inventory_lots,
        kerf_mm=req.kerf_mm,
    )

    return {
        "planning_horizon_days": req.planning_days,
        "orders_in_scope": len(active_orders),
        "bom_targets": [
            {
                "piece_key": t.piece_key,
                "material_name": t.material_name,
                "species": t.species,
                "dimensions_mm": f"{t.length_mm}×{t.width_mm}×{t.thickness_mm}",
                "length_mm": t.length_mm,
                "width_mm": t.width_mm,
                "thickness_mm": t.thickness_mm,
                "total_qty": t.total_qty,
                "heat_treatment_required": t.heat_treatment_required,
                "source_orders": t.source_orders,
                "total_vol_cft": round(t.total_vol_cft, 4),
                "available_qty": piece_availability[t.piece_key]["available_qty"],
                "projected_qty": piece_availability[t.piece_key]["projected_qty"],
                "shortfall": piece_availability[t.piece_key]["shortfall"],
                "needs_plan": piece_availability[t.piece_key]["needs_plan"],
            }
            for t in all_bom_targets
        ],
        "selected_piece_keys": req.selected_piece_keys or auto_selected_keys,
        "inventory_lots_available": len(inventory_lots),
        "scenarios": [scenario_to_dict(s) for s in scenarios],
        "recommended_scenario": next(
            (s.scenario_id for s in scenarios if s.recommended), "balanced"
        ),
    }


@router.get("/inventory-bom-classification")
async def inventory_bom_classification(
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Classify all inventory items against all active standard BOMs.
    Returns each inventory item tagged as BOM-ready (with matching BOM sizes)
    or raw (needs processing).
    """
    from app.services.holistic_cutting_planner import (
        BomTarget, InventoryLot, classify_inventory_against_bom,
    )
    from app.models.master import BOM

    # Load all active BOM targets
    bom_rows = (await db.execute(
        select(BOMItem, Material)
        .join(Material, BOMItem.material_id == Material.id)
        .join(BOM, BOMItem.bom_id == BOM.id)
        .where(BOM.is_active == True, BOM.is_custom == False,
               Material.material_type.in_(("TIMBER", "PLYWOOD")))
    )).all()

    targets_map: dict[str, BomTarget] = {}
    for item, mat in bom_rows:
        l = item.req_length_mm or mat.length_mm
        w = item.req_width_mm or mat.width_mm
        t = item.req_thickness_mm or mat.thickness_mm
        if not (l and w and t):
            continue
        species = mat.species or ""
        key = f"{species}_{int(l)}x{int(w)}x{int(t)}"
        if key not in targets_map:
            targets_map[key] = BomTarget(
                piece_key=key, material_name=mat.name, species=species,
                length_mm=float(l), width_mm=float(w), thickness_mm=float(t),
                total_qty=1, tolerance_pct=float(item.tolerance_pct or 2.0),
            )

    bom_targets = list(targets_map.values())

    # Load inventory
    inv_result = await db.execute(
        select(Inventory, Material)
        .join(Material, Inventory.material_id == Material.id)
        .where(Material.material_type.in_(("LOG", "TIMBER", "PLYWOOD")),
               Material.is_active == True)
    )
    lots = []
    for inv, mat in inv_result.all():
        free = max(0.0, inv.quantity_available - inv.quantity_reserved)
        lots.append(InventoryLot(
            inventory_id=inv.id, material_id=mat.id,
            material_name=mat.name,
            species=mat.species or "",
            length_mm=float(mat.length_mm or 0),
            width_mm=float(mat.width_mm or 0),
            thickness_mm=float(mat.thickness_mm or 0),
            heat_treated=bool(mat.heat_treated),
            free_qty_cft=float(free),
            unit=inv.unit, material_type=mat.material_type,
        ))

    bom_ready, raw = classify_inventory_against_bom(lots, bom_targets)
    bom_ready_ids = {m.lot.inventory_id for m in bom_ready}

    # Persist classification to inventory records
    for m in bom_ready:
        inv = await db.get(Inventory, m.lot.inventory_id)
        if inv and inv.bom_classification != "BOM_SIZE":
            inv.bom_classification = "BOM_SIZE"
    for r in raw:
        inv = await db.get(Inventory, r.inventory_id)
        if inv and inv.bom_classification != "MATERIAL":
            inv.bom_classification = "MATERIAL"
    await db.commit()

    return {
        "bom_ready": [
            {
                "inventory_id": m.lot.inventory_id,
                "material_name": m.lot.material_name,
                "dimensions_mm": f"{m.lot.length_mm}×{m.lot.width_mm}×{m.lot.thickness_mm}",
                "free_qty_cft": m.lot.free_qty_cft,
                "matches_bom": m.target.piece_key,
                "available_pieces": m.available_qty,
            }
            for m in bom_ready
        ],
        "raw_stock": [
            {
                "inventory_id": r.inventory_id,
                "material_name": r.material_name,
                "dimensions_mm": f"{r.length_mm}×{r.width_mm}×{r.thickness_mm}",
                "free_qty_cft": r.free_qty_cft,
                "material_type": r.material_type,
                "heat_treated": r.heat_treated,
            }
            for r in raw
        ],
        "summary": {
            "total_lots": len(lots),
            "bom_ready_lots": len(bom_ready_ids),
            "raw_lots": len(raw),
        },
    }
