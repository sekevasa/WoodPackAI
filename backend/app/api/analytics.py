"""
Analytics API

GET  /analytics/inventory-forecast      — depletion prediction per material
GET  /analytics/capacity-calibration    — historic throughput vs plan insights
POST /analytics/capacity-calibration/apply  — apply approved recalibrations
"""
from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.auth import get_current_user
from app.core.events import broadcast
from app.models.master import BOMOperation
from app.models.orders import SalesOrder, ProductionJob, ProductionStep
from app.services.analytics import (
    build_material_forecasts,
    build_capacity_calibration,
)
from app.api.pipeline import _load_inventory_snapshot, _bom_items_for_order, _material_demand_for_order

router = APIRouter(prefix="/analytics", tags=["analytics"])


# ── 1. Inventory depletion forecast ───────────────────────────────────────

@router.get("/inventory-forecast")
async def get_inventory_forecast(
    lookback_weeks: int = 26,   # 6 months of history
    horizon_weeks: int = 12,    # project 12 weeks forward
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Predicts when each material will run out based on historic consumption
    from delivered orders.

    Uses weighted linear regression (recent weeks weighted higher) to
    detect acceleration/deceleration in demand.

    Returns:
    - Per-material forecast with predicted depletion date + confidence band
    - Weekly historic consumption series
    - 12-week projected consumption series
    - Trend direction (accelerating / stable / decelerating)
    """
    inventory = await _load_inventory_snapshot(db)

    # Load delivered orders within lookback window
    cutoff = date.today() - __import__('datetime').timedelta(weeks=lookback_weeks)
    orders_result = await db.execute(
        select(SalesOrder)
        .where(
            SalesOrder.status == "DELIVERED",
            SalesOrder.actual_delivery_date >= cutoff,
        )
    )
    delivered_orders = orders_result.scalars().all()

    # Build flat consumption records
    consumption_records: list[dict] = []
    for order in delivered_orders:
        bom_items, _, _ = await _bom_items_for_order(db, order.id)
        demand = _material_demand_for_order(bom_items)
        for mat, cft in demand.items():
            consumption_records.append({
                "material_name": mat,
                "cft": cft,
                "delivery_date": order.actual_delivery_date or order.committed_delivery_date or date.today(),
            })

    forecasts = build_material_forecasts(
        inventory=inventory,
        delivered_orders=consumption_records,
        horizon_weeks=horizon_weeks,
    )

    # Enrich with trend label
    def _trend(slope: float, avg: float) -> str:
        if avg == 0:
            return "NO_DEMAND"
        ratio = slope / avg if avg > 0 else 0
        if ratio > 0.05:
            return "ACCELERATING"
        if ratio < -0.05:
            return "DECELERATING"
        return "STABLE"

    return {
        "as_of": str(date.today()),
        "lookback_weeks": lookback_weeks,
        "horizon_weeks": horizon_weeks,
        "materials": [
            {
                "material": f.material,
                "unit": f.unit,
                "qty_free": f.qty_free,
                "qty_in_seasoning": f.qty_in_seasoning,
                "avg_weekly_consumption": f.avg_weekly_consumption,
                "trend": _trend(f.trend_slope_per_week, f.avg_weekly_consumption),
                "trend_slope_per_week": f.trend_slope_per_week,
                "data_points": f.data_points,
                "predicted_depletion_date": f.predicted_depletion_date,
                "depletion_date_optimistic": f.depletion_date_optimistic,
                "depletion_date_pessimistic": f.depletion_date_pessimistic,
                "weeks_of_stock": f.weeks_of_stock,
                "confidence": f.confidence,
                "weekly_series": f.weekly_series,
                "projected_series": f.projected_series,
            }
            for f in forecasts
        ],
    }


# ── 2. Capacity calibration insights ──────────────────────────────────────

@router.get("/capacity-calibration")
async def get_capacity_calibration(
    lookback_days: int = 180,   # 6 months
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Analyses completed production steps to identify where actual throughput
    differs from planned time_per_unit_hours.

    Returns per-operation insights with recommended adjustments.
    Nothing is written — user must call /apply to commit changes.
    """
    cutoff = date.today() - __import__('datetime').timedelta(days=lookback_days)

    # Load completed steps with actual times
    steps_result = await db.execute(
        select(ProductionStep, ProductionJob, BOMOperation)
        .join(ProductionJob, ProductionStep.job_id == ProductionJob.id)
        .join(BOMOperation, ProductionStep.bom_operation_id == BOMOperation.id)
        .where(
            ProductionStep.status == "COMPLETED",
            ProductionStep.actual_start.isnot(None),
            ProductionStep.actual_end.isnot(None),
            ProductionJob.actual_start_date >= cutoff,
        )
    )
    rows = steps_result.all()

    completed_steps = []
    for step, job, bom_op in rows:
        # Compute actual hours from timestamps
        if step.actual_start and step.actual_end:
            actual_h = (step.actual_end -
                        step.actual_start).total_seconds() / 3600.0
        else:
            continue

        completed_steps.append({
            "bom_operation_id": bom_op.id,
            "operation_name": bom_op.operation_name,
            "operation_type": bom_op.operation_type,
            "bom_id": bom_op.bom_id,
            "quantity": job.quantity,
            "estimated_hours": step.estimated_hours or 0.0,
            "actual_hours": actual_h,
            "current_time_per_unit": bom_op.time_per_unit_hours,
        })

    report = build_capacity_calibration(completed_steps)

    return {
        "generated_at": report.generated_at,
        "lookback_days": lookback_days,
        "total_steps_analysed": report.total_steps_analysed,
        "summary": report.summary,
        "insights": [
            {
                "bom_operation_id": i.bom_operation_id,
                "operation_name": i.operation_name,
                "operation_type": i.operation_type,
                "bom_id": i.bom_id,
                "sample_count": i.sample_count,
                "total_planned_hours": i.total_planned_hours,
                "total_actual_hours": i.total_actual_hours,
                "efficiency_ratio": i.efficiency_ratio,
                "avg_planned_per_unit": i.avg_planned_per_unit,
                "avg_actual_per_unit": i.avg_actual_per_unit,
                "current_time_per_unit": i.current_time_per_unit,
                "recommended_time_per_unit": i.recommended_time_per_unit,
                "change_pct": i.change_pct,
                "confidence": i.confidence,
                "insight": i.insight,
            }
            for i in report.operation_insights
        ],
    }


# ── 3. Apply approved recalibrations ──────────────────────────────────────

class ApplyCalibrationRequest(BaseModel):
    approvals: list[dict]
    # [{bom_operation_id: str, approved_time_per_unit: float}]
    # User can override the recommended value before approving


@router.post("/capacity-calibration/apply")
async def apply_capacity_calibration(
    req: ApplyCalibrationRequest,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Apply user-approved time_per_unit_hours updates to BOMOperations.

    Each approval can carry the recommended value or a user-overridden value.
    After applying, broadcasts plan_refresh so the production plan recalculates.
    """
    if not req.approvals:
        raise HTTPException(400, "No approvals provided")

    updated = []
    skipped = []

    for approval in req.approvals:
        bom_op_id = approval.get("bom_operation_id")
        new_tpu = approval.get("approved_time_per_unit")

        if not bom_op_id or new_tpu is None:
            skipped.append(bom_op_id)
            continue

        bom_op = await db.get(BOMOperation, bom_op_id)
        if not bom_op:
            skipped.append(bom_op_id)
            continue

        old_tpu = bom_op.time_per_unit_hours
        bom_op.time_per_unit_hours = float(new_tpu)
        updated.append({
            "bom_operation_id": bom_op_id,
            "operation_name": bom_op.operation_name,
            "old_time_per_unit": old_tpu,
            "new_time_per_unit": float(new_tpu),
        })

    await db.commit()

    if updated:
        await broadcast("plan_refresh", {
            "reason": "capacity_recalibrated",
            "operations_updated": len(updated),
        })

    return {
        "success": True,
        "updated": updated,
        "skipped": skipped,
    }
