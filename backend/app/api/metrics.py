"""
Metrics API
===========
GET  /metrics/sales          — sales KPIs + monthly trend
GET  /metrics/production     — production KPIs + job throughput
GET  /metrics/wastage        — wastage log list + per-material totals
POST /metrics/wastage        — log a new wastage entry
GET  /metrics/reconciliation — purchased CFT = sales CFT + wastage + current stock
"""
from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import get_current_user
from app.core.database import get_db
from app.models.inventory import Inventory, WastageLog
from app.models.master import Material, Customer, Product
from app.models.orders import (
    SalesOrder, SalesOrderItem,
    ProductionJob, ProductionStep,
    PurchaseOrder, PurchaseOrderItem,
)
from app.models.base_model import gen_uuid
from app.api.pipeline import _bom_items_for_order, _material_demand_for_order

router = APIRouter(prefix="/metrics", tags=["metrics"])

_MM3_TO_CFT = 28_316_846.6


# ── helpers ────────────────────────────────────────────────────────────────

def _month_key(d: date) -> str:
    return d.strftime("%Y-%m")


def _months_back(n: int) -> list[str]:
    today = date.today()
    keys = []
    for i in range(n - 1, -1, -1):
        m = today.month - i
        y = today.year
        while m <= 0:
            m += 12
            y -= 1
        keys.append(f"{y}-{m:02d}")
    return keys


# ── 1. Sales metrics ───────────────────────────────────────────────────────

@router.get("/sales")
async def get_sales_metrics(
    months: int = 6,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    cutoff = date.today() - timedelta(days=months * 31)

    orders_result = await db.execute(
        select(SalesOrder).where(SalesOrder.created_at >= cutoff)
    )
    orders = orders_result.scalars().all()

    # Aggregate
    total_inquiries = len(orders)
    quoted = [o for o in orders if o.status not in ("INQUIRY",)]
    confirmed = [o for o in orders if o.status in (
        "CONFIRMED", "IN_PRODUCTION", "DELIVERED")]
    delivered = [o for o in orders if o.status == "DELIVERED"]

    total_revenue = sum(
        o.final_agreed_price or o.total_quoted_price or 0 for o in delivered)
    pipeline_value = sum(
        o.total_quoted_price or 0 for o in confirmed if o.status != "DELIVERED")
    avg_order_value = (total_revenue / len(delivered)) if delivered else 0.0
    conversion_rate = round(
        len(confirmed) / total_inquiries * 100, 1) if total_inquiries else 0.0

    # Monthly breakdown
    monthly: dict[str, dict] = {
        k: {"inquiries": 0, "confirmed": 0, "revenue": 0.0} for k in _months_back(months)}
    for o in orders:
        mk = _month_key(o.created_at.date() if hasattr(
            o.created_at, 'date') else o.created_at)
        if mk in monthly:
            monthly[mk]["inquiries"] += 1
            if o.status in ("CONFIRMED", "IN_PRODUCTION", "DELIVERED"):
                monthly[mk]["confirmed"] += 1
            if o.status == "DELIVERED":
                monthly[mk]["revenue"] += o.final_agreed_price or o.total_quoted_price or 0

    # Lead time: inquiry → delivery for delivered orders
    lead_times = []
    for o in delivered:
        if o.inquiry_date and o.actual_delivery_date:
            lead_times.append((o.actual_delivery_date - o.inquiry_date).days)
    avg_lead_time = round(sum(lead_times) / len(lead_times),
                          1) if lead_times else None

    # Top customers by revenue
    cust_rev: dict[str, float] = defaultdict(float)
    cust_orders: dict[str, int] = defaultdict(int)
    for o in delivered:
        cust_rev[o.customer_id] += o.final_agreed_price or o.total_quoted_price or 0
        cust_orders[o.customer_id] += 1

    cust_ids = list(cust_rev.keys())
    top_customers = []
    if cust_ids:
        custs_result = await db.execute(select(Customer).where(Customer.id.in_(cust_ids)))
        custs = {c.id: c.name for c in custs_result.scalars()}
        top_customers = sorted([
            {"customer": custs.get(cid, cid), "revenue": round(
                rev, 2), "orders": cust_orders[cid]}
            for cid, rev in cust_rev.items()
        ], key=lambda x: -x["revenue"])[:5]

    return {
        "period_months": months,
        "as_of": str(date.today()),
        "kpis": {
            "total_inquiries": total_inquiries,
            "total_quoted": len(quoted),
            "total_confirmed": len(confirmed),
            "total_delivered": len(delivered),
            "conversion_rate_pct": conversion_rate,
            "total_revenue_inr": round(total_revenue, 2),
            "pipeline_value_inr": round(pipeline_value, 2),
            "avg_order_value_inr": round(avg_order_value, 2),
            "avg_lead_time_days": avg_lead_time,
        },
        "monthly_trend": [
            {"month": k, **v} for k, v in monthly.items()
        ],
        "top_customers": top_customers,
        "status_breakdown": {
            s: sum(1 for o in orders if o.status == s)
            for s in ("INQUIRY", "QUOTED", "NEGOTIATION", "CONFIRMED", "IN_PRODUCTION", "DELIVERED", "CANCELLED")
        },
    }


# ── 2. Production metrics ──────────────────────────────────────────────────

@router.get("/production")
async def get_production_metrics(
    months: int = 6,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    cutoff = date.today() - timedelta(days=months * 31)

    jobs_result = await db.execute(
        select(ProductionJob).where(ProductionJob.created_at >= cutoff)
    )
    jobs = jobs_result.scalars().all()

    completed = [j for j in jobs if j.status == "COMPLETED"]
    in_progress = [j for j in jobs if j.status == "IN_PROGRESS"]
    planned = [j for j in jobs if j.status == "PLANNED"]

    # Cycle time: actual_start → actual_end
    cycle_times = []
    for j in completed:
        if j.actual_start_date and j.actual_end_date:
            cycle_times.append((j.actual_end_date - j.actual_start_date).days)

    avg_cycle_time = round(
        sum(cycle_times) / len(cycle_times), 1) if cycle_times else None

    # On-time: actual_end <= planned_end
    on_time = sum(
        1 for j in completed
        if j.actual_end_date and j.planned_end_date
        and j.actual_end_date <= j.planned_end_date
    )
    on_time_pct = round(on_time / len(completed) *
                        100, 1) if completed else None

    # Schedule adherence: avg days early/late
    variances = []
    for j in completed:
        if j.actual_end_date and j.planned_end_date:
            variances.append((j.actual_end_date - j.planned_end_date).days)
    avg_schedule_variance = round(
        sum(variances) / len(variances), 1) if variances else None

    # Monthly throughput (completed jobs per month)
    monthly_throughput: dict[str, int] = {k: 0 for k in _months_back(months)}
    for j in completed:
        if j.actual_end_date:
            mk = _month_key(j.actual_end_date)
            if mk in monthly_throughput:
                monthly_throughput[mk] += 1

    # Total units produced
    total_units = sum(j.quantity for j in completed)

    # Utilisation: actual hours / available hours
    steps_result = await db.execute(
        select(ProductionStep).where(
            ProductionStep.status == "COMPLETED",
            ProductionStep.actual_start.isnot(None),
            ProductionStep.actual_end.isnot(None),
        )
    )
    steps = steps_result.scalars().all()
    total_actual_hours = sum(
        (s.actual_end - s.actual_start).total_seconds() / 3600
        for s in steps if s.actual_start and s.actual_end
    )
    total_planned_hours = sum(s.estimated_hours or 0 for s in steps)
    labour_efficiency = round(
        total_planned_hours / total_actual_hours * 100, 1) if total_actual_hours else None

    return {
        "period_months": months,
        "as_of": str(date.today()),
        "kpis": {
            "total_jobs": len(jobs),
            "completed_jobs": len(completed),
            "in_progress_jobs": len(in_progress),
            "planned_jobs": len(planned),
            "total_units_produced": total_units,
            "avg_cycle_time_days": avg_cycle_time,
            "on_time_delivery_pct": on_time_pct,
            "avg_schedule_variance_days": avg_schedule_variance,
            "total_actual_hours": round(total_actual_hours, 1),
            "total_planned_hours": round(total_planned_hours, 1),
            "labour_efficiency_pct": labour_efficiency,
        },
        "monthly_throughput": [
            {"month": k, "jobs_completed": v} for k, v in monthly_throughput.items()
        ],
        "status_breakdown": {
            s: sum(1 for j in jobs if j.status == s)
            for s in ("PLANNED", "MATERIAL_READY", "IN_PROGRESS", "SEASONING", "COMPLETED", "ON_HOLD")
        },
    }


# ── 3. Wastage tracking ────────────────────────────────────────────────────

class WastageIn(BaseModel):
    material_id: str
    wastage_type: str          # SAWDUST | END_BITS | DEFECT | OTHER
    quantity_cft: float
    log_date: Optional[str] = None
    production_job_id: Optional[str] = None
    notes: Optional[str] = None


@router.get("/wastage")
async def get_wastage(
    months: int = 6,
    material_id: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    cutoff = date.today() - timedelta(days=months * 31)
    query = (
        select(WastageLog, Material)
        .join(Material, WastageLog.material_id == Material.id)
        .where(WastageLog.log_date >= cutoff)
    )
    if material_id:
        query = query.where(WastageLog.material_id == material_id)
    query = query.order_by(WastageLog.log_date.desc())

    result = await db.execute(query)
    rows = result.all()

    # Per-material totals
    mat_totals: dict[str, dict] = defaultdict(lambda: {
        "material": "", "unit": "CFT",
        "SAWDUST": 0.0, "END_BITS": 0.0, "DEFECT": 0.0, "OTHER": 0.0, "total": 0.0
    })
    for log, mat in rows:
        mt = mat_totals[mat.name]
        mt["material"] = mat.name
        mt[log.wastage_type] = round(
            mt.get(log.wastage_type, 0.0) + log.quantity_cft, 4)
        mt["total"] = round(mt["total"] + log.quantity_cft, 4)

    # Monthly wastage trend
    monthly: dict[str, float] = {k: 0.0 for k in _months_back(months)}
    for log, _ in rows:
        mk = _month_key(log.log_date)
        if mk in monthly:
            monthly[mk] = round(monthly[mk] + log.quantity_cft, 4)

    return {
        "period_months": months,
        "as_of": str(date.today()),
        "total_wastage_cft": round(sum(mt["total"] for mt in mat_totals.values()), 4),
        "by_type": {
            t: round(sum(mt.get(t, 0) for mt in mat_totals.values()), 4)
            for t in ("SAWDUST", "END_BITS", "DEFECT", "OTHER")
        },
        "by_material": list(mat_totals.values()),
        "monthly_trend": [{"month": k, "wastage_cft": v} for k, v in monthly.items()],
        "log": [
            {
                "id": log.id,
                "material": mat.name,
                "wastage_type": log.wastage_type,
                "quantity_cft": log.quantity_cft,
                "log_date": str(log.log_date),
                "production_job_id": log.production_job_id,
                "notes": log.notes,
                "logged_by": log.logged_by,
            }
            for log, mat in rows
        ],
    }


@router.post("/wastage")
async def log_wastage(
    data: WastageIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    mat = await db.get(Material, data.material_id)
    if not mat:
        raise HTTPException(404, "Material not found")

    valid_types = ("SAWDUST", "END_BITS", "DEFECT", "OTHER")
    if data.wastage_type not in valid_types:
        raise HTTPException(400, f"wastage_type must be one of {valid_types}")

    log_date = date.fromisoformat(
        data.log_date) if data.log_date else date.today()

    obj = WastageLog(
        id=gen_uuid(),
        material_id=data.material_id,
        wastage_type=data.wastage_type,
        quantity_cft=data.quantity_cft,
        log_date=log_date,
        production_job_id=data.production_job_id,
        notes=data.notes,
        logged_by=user.get("email") or user.get("sub", "system"),
    )
    db.add(obj)
    await db.commit()
    await db.refresh(obj)
    return {"id": obj.id, "material": mat.name, "wastage_type": obj.wastage_type,
            "quantity_cft": obj.quantity_cft, "log_date": str(obj.log_date)}


# ── 4. Material reconciliation ─────────────────────────────────────────────

@router.get("/reconciliation")
async def get_reconciliation(
    months: int = 6,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Per-material reconciliation:

      Purchased CFT  =  Sales CFT consumed  +  Wastage CFT  +  Current stock CFT

    Variance = Purchased - (Sales + Wastage + Current stock)
    A positive variance means unaccounted loss; negative means data gap.
    """
    cutoff = date.today() - timedelta(days=months * 31)

    # ── Purchased CFT (delivered POs in period) ────────────────────────────
    po_result = await db.execute(
        select(PurchaseOrderItem, Material)
        .join(Material, PurchaseOrderItem.material_id == Material.id)
        .join(PurchaseOrder, PurchaseOrderItem.po_id == PurchaseOrder.id)
        .where(
            PurchaseOrder.status == "DELIVERED",
            PurchaseOrder.actual_delivery_date >= cutoff,
        )
    )
    purchased: dict[str, float] = defaultdict(float)
    purchased_cost: dict[str, float] = defaultdict(float)
    for poi, mat in po_result.all():
        purchased[mat.name] += poi.quantity
        purchased_cost[mat.name] += poi.line_total or (
            poi.quantity * poi.unit_price)

    # ── Sales CFT consumed (delivered orders in period) ────────────────────
    so_result = await db.execute(
        select(SalesOrder).where(
            SalesOrder.status == "DELIVERED",
            SalesOrder.actual_delivery_date >= cutoff,
        )
    )
    delivered_orders = so_result.scalars().all()

    sales_consumed: dict[str, float] = defaultdict(float)
    for order in delivered_orders:
        bom_items, _, _ = await _bom_items_for_order(db, order.id)
        demand = _material_demand_for_order(bom_items)
        for mat, cft in demand.items():
            sales_consumed[mat] += cft

    # ── Wastage CFT (logged in period) ────────────────────────────────────
    wlog_result = await db.execute(
        select(WastageLog, Material)
        .join(Material, WastageLog.material_id == Material.id)
        .where(WastageLog.log_date >= cutoff)
    )
    wastage: dict[str, float] = defaultdict(float)
    wastage_by_type: dict[str, dict] = defaultdict(lambda: defaultdict(float))
    for log, mat in wlog_result.all():
        wastage[mat.name] += log.quantity_cft
        wastage_by_type[mat.name][log.wastage_type] += log.quantity_cft

    # ── Current stock CFT ─────────────────────────────────────────────────
    inv_result = await db.execute(
        select(Inventory, Material).join(
            Material, Inventory.material_id == Material.id)
    )
    current_stock: dict[str, float] = {}
    stock_unit: dict[str, str] = {}
    for inv, mat in inv_result.all():
        current_stock[mat.name] = round(inv.quantity_available, 4)
        stock_unit[mat.name] = inv.unit

    # ── Build reconciliation rows ─────────────────────────────────────────
    all_materials = set(purchased) | set(
        sales_consumed) | set(wastage) | set(current_stock)

    rows = []
    for mat in sorted(all_materials):
        p = round(purchased.get(mat, 0.0), 4)
        s = round(sales_consumed.get(mat, 0.0), 4)
        w = round(wastage.get(mat, 0.0), 4)
        c = round(current_stock.get(mat, 0.0), 4)
        accounted = round(s + w + c, 4)
        variance = round(p - accounted, 4)
        variance_pct = round(variance / p * 100, 2) if p > 0 else None

        rows.append({
            "material": mat,
            "unit": stock_unit.get(mat, "CFT"),
            "purchased_cft": p,
            "purchased_cost_inr": round(purchased_cost.get(mat, 0.0), 2),
            "sales_consumed_cft": s,
            "wastage_cft": w,
            "wastage_breakdown": {
                t: round(wastage_by_type[mat].get(t, 0.0), 4)
                for t in ("SAWDUST", "END_BITS", "DEFECT", "OTHER")
            },
            "current_stock_cft": c,
            "total_accounted_cft": accounted,
            "variance_cft": variance,
            "variance_pct": variance_pct,
            "balanced": abs(variance) < 0.5,   # within 0.5 CFT tolerance
        })

    total_purchased = round(sum(r["purchased_cft"] for r in rows), 4)
    total_sales = round(sum(r["sales_consumed_cft"] for r in rows), 4)
    total_wastage = round(sum(r["wastage_cft"] for r in rows), 4)
    total_stock = round(sum(r["current_stock_cft"] for r in rows), 4)
    total_variance = round(
        total_purchased - (total_sales + total_wastage + total_stock), 4)

    return {
        "period_months": months,
        "as_of": str(date.today()),
        "formula": "Purchased = Sales consumed + Wastage + Current stock",
        "summary": {
            "total_purchased_cft": total_purchased,
            "total_sales_consumed_cft": total_sales,
            "total_wastage_cft": total_wastage,
            "total_current_stock_cft": total_stock,
            "total_variance_cft": total_variance,
            "balanced_materials": sum(1 for r in rows if r["balanced"]),
            "unbalanced_materials": sum(1 for r in rows if not r["balanced"]),
        },
        "materials": rows,
    }
