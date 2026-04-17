"""
Order Pipeline & Inventory Runway API

Answers:
  1. GET /pipeline/orders          — all active orders with material demand per order
  2. GET /pipeline/inventory-runway — simulate orders in sequence, show where inventory
                                      runs out per material and which order causes it
  3. GET /pipeline/inventory-days   — days of stock remaining per material at current
                                      demand rate (rolling 30-day average)
  4. GET /pipeline/summary          — dashboard-level numbers
"""
from __future__ import annotations

from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func

from app.core.database import get_db
from app.core.auth import get_current_user
from app.models.master import BOMItem, Material, Customer
from app.models.inventory import Inventory
from app.models.orders import SalesOrder, SalesOrderItem, PurchaseOrder, PurchaseOrderItem

router = APIRouter(prefix="/pipeline", tags=["pipeline"])

# Orders that are "active" (consuming or about to consume inventory)
ACTIVE_STATUSES = ("CONFIRMED", "IN_PRODUCTION", "QUOTED", "NEGOTIATION")
# Orders already done — excluded from runway
DONE_STATUSES = ("DELIVERED", "CANCELLED")


# ── Helpers ────────────────────────────────────────────────────────────────

async def _load_inventory_snapshot(db: AsyncSession) -> dict[str, dict]:
    """Returns {material_name: {qty_free, unit, length_mm, width_mm, thickness_mm}}"""
    result = await db.execute(
        select(Inventory, Material).join(
            Material, Inventory.material_id == Material.id)
    )
    return {
        mat.name: {
            "qty_free": max(0.0, inv.quantity_available - inv.quantity_reserved),
            "qty_available": inv.quantity_available,
            "qty_reserved": inv.quantity_reserved,
            "qty_in_seasoning": inv.quantity_in_seasoning,
            "unit": inv.unit,
            "length_mm": mat.length_mm,
            "width_mm": mat.width_mm,
            "thickness_mm": mat.thickness_mm,
            "cost_per_unit": mat.cost_per_unit,
        }
        for inv, mat in result.all()
    }


async def _load_incoming_po_stock(db: AsyncSession) -> dict[str, float]:
    """Returns {material_name: total_incoming_cft} from open POs."""
    result = await db.execute(
        select(PurchaseOrderItem, Material)
        .join(Material, PurchaseOrderItem.material_id == Material.id)
        .join(PurchaseOrder, PurchaseOrderItem.po_id == PurchaseOrder.id)
        .where(PurchaseOrder.status.in_(("SENT", "ACKNOWLEDGED")))
    )
    incoming: dict[str, float] = {}
    for poi, mat in result.all():
        incoming[mat.name] = incoming.get(mat.name, 0.0) + poi.quantity
    return incoming


async def _bom_items_for_order(db: AsyncSession, order_id: str) -> tuple[list[dict], list[int], list[str]]:
    """Load all BOM items for all line items of an order."""
    li_result = await db.execute(
        select(SalesOrderItem).where(SalesOrderItem.order_id == order_id)
    )
    line_items = li_result.scalars().all()

    all_bom_items: list[dict] = []
    quantities: list[int] = []
    bom_ids: list[str] = []

    for li in line_items:
        if not li.bom_id:
            continue
        items_result = await db.execute(
            select(BOMItem, Material)
            .join(Material, BOMItem.material_id == Material.id)
            .where(BOMItem.bom_id == li.bom_id)
        )
        for item, mat in items_result.all():
            all_bom_items.append({
                "material_name": mat.name,
                "quantity": item.quantity,
                "unit": item.unit,
                "req_length_mm": item.req_length_mm or mat.length_mm,
                "req_width_mm": item.req_width_mm or mat.width_mm,
                "req_thickness_mm": item.req_thickness_mm or mat.thickness_mm,
                "tolerance_pct": item.tolerance_pct or 2.0,
                "cost_per_unit": mat.cost_per_unit,
                "bom_id": li.bom_id,
                "line_item_quantity": li.quantity,
            })
        quantities.append(li.quantity)
        bom_ids.append(li.bom_id or "")

    return all_bom_items, quantities, bom_ids


def _material_demand_for_order(bom_items: list[dict]) -> dict[str, float]:
    """
    Compute total CFT demand per material for an order.
    Uses piece volume × quantity as a proxy when cutting plan is not run.
    """
    demand: dict[str, float] = {}
    for item in bom_items:
        mat = item["material_name"]
        qty_per_unit = item["quantity"]
        order_qty = item.get("line_item_quantity", 1)
        total_qty = qty_per_unit * order_qty

        # If dimensions available, compute volume in CFT
        l = item.get("req_length_mm") or 0
        w = item.get("req_width_mm") or 0
        t = item.get("req_thickness_mm") or 0
        if l and w and t:
            vol_cft = (l * w * t * total_qty) / 28_316_846.6
        else:
            vol_cft = total_qty  # fallback: treat quantity as CFT

        demand[mat] = round(demand.get(mat, 0.0) + vol_cft, 4)
    return demand


# ── 1. Order pipeline ──────────────────────────────────────────────────────

@router.get("/orders")
async def get_order_pipeline(
    # comma-separated, default = ACTIVE_STATUSES
    include_statuses: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Returns all active orders in priority sequence with:
    - Material demand per order (CFT per material)
    - Feasibility against current inventory (simulated in order sequence)
    - Estimated delivery date
    - Status
    """
    statuses = tuple(include_statuses.split(
        ",")) if include_statuses else ACTIVE_STATUSES

    orders_result = await db.execute(
        select(SalesOrder, Customer)
        .join(Customer, SalesOrder.customer_id == Customer.id)
        .where(SalesOrder.status.in_(statuses))
        .order_by(
            # CONFIRMED first, then by requested delivery date
            SalesOrder.committed_delivery_date.asc().nulls_last(),
            SalesOrder.requested_delivery_date.asc().nulls_last(),
            SalesOrder.created_at.asc(),
        )
    )
    orders = orders_result.all()

    inventory = await _load_inventory_snapshot(db)
    # Mutable running balance for simulation
    running_stock: dict[str, float] = {
        m: v["qty_free"] for m, v in inventory.items()}

    pipeline = []
    for order, customer in orders:
        bom_items, quantities, bom_ids = await _bom_items_for_order(db, order.id)
        demand = _material_demand_for_order(bom_items)

        # Check feasibility against running stock
        material_status: list[dict] = []
        order_feasible = True
        for mat, needed_cft in demand.items():
            avail = running_stock.get(mat, 0.0)
            sufficient = avail >= needed_cft
            if not sufficient:
                order_feasible = False
            material_status.append({
                "material": mat,
                "needed_cft": round(needed_cft, 3),
                "available_cft": round(avail, 3),
                "sufficient": sufficient,
                "shortfall_cft": round(max(0.0, needed_cft - avail), 3),
            })
            # Deduct from running stock (even if insufficient — shows cumulative drain)
            running_stock[mat] = max(0.0, avail - needed_cft)

        pipeline.append({
            "order_id": order.id,
            "order_number": order.order_number,
            "customer_name": customer.name,
            "status": order.status,
            "requested_delivery_date": str(order.requested_delivery_date) if order.requested_delivery_date else None,
            "committed_delivery_date": str(order.committed_delivery_date) if order.committed_delivery_date else None,
            "total_quoted_price": order.total_quoted_price,
            "material_demand": demand,
            "material_status": material_status,
            "feasible_from_current_stock": order_feasible,
            "bom_ids": bom_ids,
        })

    return {
        "as_of": str(date.today()),
        "total_orders": len(pipeline),
        "fully_covered_orders": sum(1 for o in pipeline if o["feasible_from_current_stock"]),
        "orders": pipeline,
        "remaining_stock_after_pipeline": {
            m: round(v, 3) for m, v in running_stock.items()
        },
    }


# ── 2. Inventory runway ────────────────────────────────────────────────────

@router.get("/inventory-runway")
async def get_inventory_runway(
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Simulates fulfilling orders in sequence and identifies:
    - The last order each material can fully support
    - The first order where each material runs out
    - Total CFT consumed vs available per material
    - Incoming stock from open POs
    """
    orders_result = await db.execute(
        select(SalesOrder, Customer)
        .join(Customer, SalesOrder.customer_id == Customer.id)
        .where(SalesOrder.status.in_(ACTIVE_STATUSES))
        .order_by(
            SalesOrder.committed_delivery_date.asc().nulls_last(),
            SalesOrder.requested_delivery_date.asc().nulls_last(),
            SalesOrder.created_at.asc(),
        )
    )
    orders = orders_result.all()

    inventory = await _load_inventory_snapshot(db)
    incoming_pos = await _load_incoming_po_stock(db)

    # Per-material runway tracking
    material_runway: dict[str, dict] = {}
    for mat, inv in inventory.items():
        material_runway[mat] = {
            "material": mat,
            "unit": inv["unit"],
            "qty_free": round(inv["qty_free"], 3),
            "qty_in_seasoning": round(inv["qty_in_seasoning"], 3),
            "incoming_po_qty": round(incoming_pos.get(mat, 0.0), 3),
            "total_effective_stock": round(
                inv["qty_free"] + incoming_pos.get(mat, 0.0), 3
            ),
            "total_consumed": 0.0,
            "last_supported_order": None,   # order_number of last fully-covered order
            "first_shortfall_order": None,  # order_number where it first runs short
            "orders_supported": 0,
            "remaining_after_pipeline": 0.0,
        }

    running_stock: dict[str, float] = {
        m: material_runway[m]["total_effective_stock"]
        for m in material_runway
    }

    order_runway: list[dict] = []
    for order, customer in orders:
        bom_items, _, _ = await _bom_items_for_order(db, order.id)
        demand = _material_demand_for_order(bom_items)

        order_material_detail: list[dict] = []
        order_fully_covered = True

        for mat, needed in demand.items():
            if mat not in material_runway:
                # Material not in inventory at all
                material_runway[mat] = {
                    "material": mat,
                    "unit": "CFT",
                    "qty_free": 0.0,
                    "qty_in_seasoning": 0.0,
                    "incoming_po_qty": 0.0,
                    "total_effective_stock": 0.0,
                    "total_consumed": 0.0,
                    "last_supported_order": None,
                    "first_shortfall_order": None,
                    "orders_supported": 0,
                    "remaining_after_pipeline": 0.0,
                }
                running_stock[mat] = 0.0

            avail = running_stock.get(mat, 0.0)
            covered = avail >= needed
            shortfall = round(max(0.0, needed - avail), 3)

            if not covered:
                order_fully_covered = False
                if material_runway[mat]["first_shortfall_order"] is None:
                    material_runway[mat]["first_shortfall_order"] = order.order_number
            else:
                material_runway[mat]["last_supported_order"] = order.order_number
                material_runway[mat]["orders_supported"] += 1

            material_runway[mat]["total_consumed"] = round(
                material_runway[mat]["total_consumed"] + needed, 3
            )
            running_stock[mat] = max(0.0, avail - needed)

            order_material_detail.append({
                "material": mat,
                "needed_cft": round(needed, 3),
                "available_cft": round(avail, 3),
                "covered": covered,
                "shortfall_cft": shortfall,
            })

        order_runway.append({
            "order_number": order.order_number,
            "customer": customer.name,
            "status": order.status,
            "delivery_date": str(order.committed_delivery_date or order.requested_delivery_date or ""),
            "fully_covered": order_fully_covered,
            "materials": order_material_detail,
        })

    # Final remaining stock
    for mat in material_runway:
        material_runway[mat]["remaining_after_pipeline"] = round(
            running_stock.get(mat, 0.0), 3
        )

    return {
        "as_of": str(date.today()),
        "material_runway": list(material_runway.values()),
        "order_sequence": order_runway,
        "summary": {
            "total_orders": len(order_runway),
            "fully_covered": sum(1 for o in order_runway if o["fully_covered"]),
            "partially_covered": sum(1 for o in order_runway if not o["fully_covered"]),
        },
    }


# ── 3. Days of stock ───────────────────────────────────────────────────────

@router.get("/inventory-days")
async def get_inventory_days(
    lookback_days: int = 30,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Estimates how many working days of stock remain per material,
    based on average daily consumption from confirmed orders in the
    last `lookback_days` days.

    Also shows: days until incoming PO stock arrives (from open POs).
    """
    inventory = await _load_inventory_snapshot(db)
    incoming_pos = await _load_incoming_po_stock(db)

    # Compute average daily demand from recent confirmed/delivered orders
    cutoff = date.today() - timedelta(days=lookback_days)
    recent_result = await db.execute(
        select(SalesOrder)
        .where(
            SalesOrder.status.in_(("CONFIRMED", "IN_PRODUCTION", "DELIVERED")),
            SalesOrder.created_at >= cutoff,
        )
    )
    recent_orders = recent_result.scalars().all()

    total_demand: dict[str, float] = {}
    for order in recent_orders:
        bom_items, _, _ = await _bom_items_for_order(db, order.id)
        demand = _material_demand_for_order(bom_items)
        for mat, cft in demand.items():
            total_demand[mat] = total_demand.get(mat, 0.0) + cft

    # Working days in lookback period (approx 6/7 of calendar days)
    working_days_in_period = max(1, int(lookback_days * 6 / 7))

    result = []
    for mat, inv in inventory.items():
        avg_daily = total_demand.get(mat, 0.0) / working_days_in_period
        free = inv["qty_free"]
        incoming = incoming_pos.get(mat, 0.0)

        if avg_daily > 0:
            days_current = round(free / avg_daily, 1)
            days_with_incoming = round((free + incoming) / avg_daily, 1)
        else:
            days_current = None   # no recent demand — can't estimate
            days_with_incoming = None

        result.append({
            "material": mat,
            "unit": inv["unit"],
            "qty_free": round(free, 3),
            "qty_in_seasoning": round(inv["qty_in_seasoning"], 3),
            "incoming_po_qty": round(incoming, 3),
            "avg_daily_consumption_cft": round(avg_daily, 4),
            "days_of_stock_current": days_current,
            "days_of_stock_with_incoming_po": days_with_incoming,
            "status": _stock_status(days_current),
        })

    # Sort: critical first
    result.sort(key=lambda x: (
        x["days_of_stock_current"] if x["days_of_stock_current"] is not None else 9999
    ))

    return {
        "as_of": str(date.today()),
        "lookback_days": lookback_days,
        "working_days_used": working_days_in_period,
        "materials": result,
    }


def _stock_status(days: Optional[float]) -> str:
    if days is None:
        return "NO_DEMAND"
    if days <= 7:
        return "CRITICAL"
    if days <= 21:
        return "LOW"
    if days <= 45:
        return "ADEQUATE"
    return "HEALTHY"


# ── 4. Dashboard summary ───────────────────────────────────────────────────

@router.get("/summary")
async def get_pipeline_summary(
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Single endpoint for the dashboard pipeline widget:
    - Order counts by status
    - Inventory health per material
    - Next order at risk (first order that can't be fulfilled)
    - Total pipeline value
    """
    # Order counts
    status_counts: dict[str, int] = {}
    counts_result = await db.execute(
        select(SalesOrder.status, func.count(SalesOrder.id))
        .where(SalesOrder.status.not_in(DONE_STATUSES))
        .group_by(SalesOrder.status)
    )
    for status, count in counts_result.all():
        status_counts[status] = count

    # Pipeline value (confirmed + in_production)
    value_result = await db.execute(
        select(func.sum(SalesOrder.total_quoted_price))
        .where(SalesOrder.status.in_(("CONFIRMED", "IN_PRODUCTION")))
    )
    pipeline_value = value_result.scalar() or 0.0

    # Inventory health
    inventory = await _load_inventory_snapshot(db)
    incoming_pos = await _load_incoming_po_stock(db)

    inv_health = []
    for mat, inv in inventory.items():
        free = inv["qty_free"]
        incoming = incoming_pos.get(mat, 0.0)
        inv_health.append({
            "material": mat,
            "qty_free": round(free, 3),
            "qty_in_seasoning": round(inv["qty_in_seasoning"], 3),
            "incoming_po_qty": round(incoming, 3),
            "unit": inv["unit"],
        })

    # First order at risk
    orders_result = await db.execute(
        select(SalesOrder, Customer)
        .join(Customer, SalesOrder.customer_id == Customer.id)
        .where(SalesOrder.status.in_(ACTIVE_STATUSES))
        .order_by(
            SalesOrder.committed_delivery_date.asc().nulls_last(),
            SalesOrder.requested_delivery_date.asc().nulls_last(),
            SalesOrder.created_at.asc(),
        )
    )
    orders = orders_result.all()

    running_stock = {m: v["qty_free"] for m, v in inventory.items()}
    first_at_risk = None

    for order, customer in orders:
        bom_items, _, _ = await _bom_items_for_order(db, order.id)
        demand = _material_demand_for_order(bom_items)
        order_ok = all(running_stock.get(m, 0) >= d for m, d in demand.items())
        for m, d in demand.items():
            running_stock[m] = max(0.0, running_stock.get(m, 0) - d)
        if not order_ok and first_at_risk is None:
            first_at_risk = {
                "order_number": order.order_number,
                "customer": customer.name,
                "delivery_date": str(order.committed_delivery_date or order.requested_delivery_date or ""),
                "status": order.status,
            }

    return {
        "as_of": str(date.today()),
        "order_counts": status_counts,
        "pipeline_value_inr": round(pipeline_value, 2),
        "inventory_health": inv_health,
        "first_order_at_risk": first_at_risk,
        "total_active_orders": sum(status_counts.values()),
    }
