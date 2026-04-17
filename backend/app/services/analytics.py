"""
Analytics Service
=================
Two capabilities:

1. Inventory Depletion Prediction
   - Pulls historic consumption from DELIVERED orders (rolling windows)
   - Fits a weighted linear trend (recent weeks weighted higher)
   - Projects forward: predicted depletion date + 80% confidence band
   - Falls back to simple average when data is sparse

2. Capacity Recalibration
   - Compares planned vs actual hours on completed ProductionSteps
   - Computes per-operation-type efficiency ratio
   - Derives recommended time_per_unit_hours adjustments
   - Returns insights ready for user approval (nothing written until approved)
"""
from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Optional


# ── Tiny stats helpers (no numpy/scipy dependency) ─────────────────────────

def _weighted_linear_regression(
    xs: list[float], ys: list[float], ws: list[float]
) -> tuple[float, float]:
    """
    Returns (slope, intercept) for weighted least-squares y = slope*x + intercept.
    xs, ys, ws must be same length.  ws are non-negative weights.
    """
    sw = sum(ws)
    if sw == 0 or len(xs) < 2:
        return 0.0, (sum(y * w for y, w in zip(ys, ws)) / sw if sw else 0.0)

    sx = sum(w * x for w, x in zip(ws, xs))
    sy = sum(w * y for w, y in zip(ws, ys))
    sxx = sum(w * x * x for w, x in zip(ws, xs))
    sxy = sum(w * x * y for w, x, y in zip(ws, xs, ys))

    denom = sw * sxx - sx * sx
    if abs(denom) < 1e-12:
        return 0.0, sy / sw

    slope = (sw * sxy - sx * sy) / denom
    intercept = (sy - slope * sx) / sw
    return slope, intercept


def _residual_std(
    xs: list[float], ys: list[float], ws: list[float],
    slope: float, intercept: float,
) -> float:
    """Weighted residual standard deviation."""
    sw = sum(ws)
    if sw == 0 or len(xs) < 3:
        return 0.0
    ss = sum(w * (y - (slope * x + intercept))
             ** 2 for w, x, y in zip(ws, xs, ys))
    return math.sqrt(ss / sw)


# ── 1. Inventory depletion prediction ─────────────────────────────────────

@dataclass
class MaterialForecast:
    material: str
    unit: str
    qty_free: float
    qty_in_seasoning: float

    # Trend
    avg_weekly_consumption: float          # CFT/week (weighted recent)
    trend_slope_per_week: float            # positive = accelerating demand
    data_points: int                       # number of weekly buckets used

    # Predictions
    predicted_depletion_date: Optional[str]   # None if no demand
    depletion_date_optimistic: Optional[str]  # +1 std band
    depletion_date_pessimistic: Optional[str]  # -1 std band

    # Weeks of stock
    weeks_of_stock: Optional[float]
    confidence: str   # HIGH / MEDIUM / LOW / NO_DATA

    # Weekly series for chart
    weekly_series: list[dict] = field(default_factory=list)
    # [{week_start, consumption_cft}]

    # Projected series (next 12 weeks)
    projected_series: list[dict] = field(default_factory=list)
    # [{week_start, projected_cft, lower_cft, upper_cft}]


def build_material_forecasts(
    inventory: dict[str, dict],          # from _load_inventory_snapshot
    # [{material_name, cft, delivery_date}]
    delivered_orders: list[dict],
    horizon_weeks: int = 12,
) -> list[MaterialForecast]:
    """
    Build per-material depletion forecasts.

    delivered_orders: flat list of material consumption records from
    completed orders.  Each record: {material_name, cft, delivery_date (date)}.
    """
    today = date.today()

    # Bucket consumption into ISO weeks
    # week_key = (year, week_number)
    weekly: dict[str, dict[tuple, float]] = defaultdict(
        lambda: defaultdict(float))
    for rec in delivered_orders:
        d = rec["delivery_date"]
        if isinstance(d, str):
            d = date.fromisoformat(d)
        wk = d.isocalendar()[:2]   # (year, week)
        weekly[rec["material_name"]][wk] += rec["cft"]

    forecasts: list[MaterialForecast] = []

    for mat, inv in inventory.items():
        wk_data = weekly.get(mat, {})
        qty_free = inv["qty_free"]
        qty_seasoning = inv.get("qty_in_seasoning", 0.0)
        unit = inv["unit"]

        if not wk_data:
            forecasts.append(MaterialForecast(
                material=mat, unit=unit,
                qty_free=round(qty_free, 3),
                qty_in_seasoning=round(qty_seasoning, 3),
                avg_weekly_consumption=0.0,
                trend_slope_per_week=0.0,
                data_points=0,
                predicted_depletion_date=None,
                depletion_date_optimistic=None,
                depletion_date_pessimistic=None,
                weeks_of_stock=None,
                confidence="NO_DATA",
            ))
            continue

        # Sort weeks chronologically
        sorted_wks = sorted(wk_data.keys())
        # Convert week keys to "weeks ago" (negative = past)

        def wk_to_date(yw: tuple) -> date:
            y, w = yw
            return date.fromisocalendar(y, w, 1)  # Monday of that week

        wk_dates = [wk_to_date(w) for w in sorted_wks]
        wk_cfts = [wk_data[w] for w in sorted_wks]

        # x = weeks from today (negative = past)
        xs = [(d - today).days / 7.0 for d in wk_dates]
        ys = wk_cfts

        # Weights: exponential decay — recent weeks count more
        # w_i = exp(x_i / half_life)  where half_life = 8 weeks
        half_life = 8.0
        ws = [math.exp(x / half_life) for x in xs]

        slope, intercept = _weighted_linear_regression(xs, ys, ws)
        std = _residual_std(xs, ys, ws, slope, intercept)

        # Current weekly demand = prediction at x=0
        current_weekly = max(0.0, intercept)

        # Confidence based on data points
        n = len(sorted_wks)
        if n >= 8:
            confidence = "HIGH"
        elif n >= 4:
            confidence = "MEDIUM"
        else:
            confidence = "LOW"

        # Build weekly series for chart
        weekly_series = [
            {"week_start": str(wk_dates[i]),
             "consumption_cft": round(wk_cfts[i], 3)}
            for i in range(len(sorted_wks))
        ]

        # Project forward
        projected_series = []
        for fw in range(1, horizon_weeks + 1):
            proj = max(0.0, slope * fw + intercept)
            lower = max(0.0, proj - std)
            upper = proj + std
            proj_date = today + timedelta(weeks=fw)
            projected_series.append({
                "week_start": str(proj_date),
                "projected_cft": round(proj, 3),
                "lower_cft": round(lower, 3),
                "upper_cft": round(upper, 3),
            })

        # Depletion date: when cumulative projected consumption >= qty_free
        def _depletion_weeks(weekly_rate_fn) -> Optional[float]:
            """Weeks until stock runs out given a weekly consumption function."""
            stock = qty_free
            for fw in range(1, 520):   # cap at 10 years
                w = max(0.0, weekly_rate_fn(fw))
                stock -= w
                if stock <= 0:
                    return float(fw)
            return None  # doesn't deplete in 10 years

        dep_weeks = _depletion_weeks(lambda fw: slope * fw + intercept)
        dep_weeks_opt = _depletion_weeks(
            lambda fw: slope * fw + intercept - std)
        dep_weeks_pes = _depletion_weeks(
            lambda fw: slope * fw + intercept + std)

        def _weeks_to_date(w: Optional[float]) -> Optional[str]:
            if w is None:
                return None
            return str(today + timedelta(weeks=w))

        forecasts.append(MaterialForecast(
            material=mat, unit=unit,
            qty_free=round(qty_free, 3),
            qty_in_seasoning=round(qty_seasoning, 3),
            avg_weekly_consumption=round(current_weekly, 4),
            trend_slope_per_week=round(slope, 5),
            data_points=n,
            predicted_depletion_date=_weeks_to_date(dep_weeks),
            depletion_date_optimistic=_weeks_to_date(dep_weeks_opt),
            depletion_date_pessimistic=_weeks_to_date(dep_weeks_pes),
            weeks_of_stock=round(dep_weeks, 1) if dep_weeks else None,
            confidence=confidence,
            weekly_series=weekly_series,
            projected_series=projected_series,
        ))

    # Sort: soonest depletion first
    forecasts.sort(key=lambda f: (
        f.predicted_depletion_date or "9999-99-99"
    ))
    return forecasts


# ── 2. Capacity recalibration ──────────────────────────────────────────────

@dataclass
class OperationInsight:
    operation_type: str
    bom_operation_id: str
    operation_name: str
    bom_id: str

    # Historic actuals
    sample_count: int                    # number of completed steps analysed
    total_planned_hours: float
    total_actual_hours: float
    # actual / planned  (>1 = slower than planned)
    efficiency_ratio: float
    avg_planned_per_unit: float          # hours per unit (planned)
    avg_actual_per_unit: float           # hours per unit (actual)

    # Recommendation
    current_time_per_unit: float
    recommended_time_per_unit: float
    change_pct: float                    # % change from current
    confidence: str                      # HIGH / MEDIUM / LOW

    # Explanation
    insight: str


@dataclass
class CapacityCalibrationReport:
    generated_at: str
    total_steps_analysed: int
    operation_insights: list[OperationInsight]
    summary: dict


def build_capacity_calibration(
    completed_steps: list[dict],
    # [{bom_operation_id, operation_name, operation_type, bom_id,
    #   quantity, estimated_hours, actual_hours,
    #   current_time_per_unit}]
) -> CapacityCalibrationReport:
    """
    Analyse completed production steps to recommend time_per_unit_hours
    adjustments.

    completed_steps: list of dicts from DB join of ProductionStep +
    BOMOperation + ProductionJob.
    """
    # Group by bom_operation_id
    groups: dict[str, list[dict]] = defaultdict(list)
    for s in completed_steps:
        groups[s["bom_operation_id"]].append(s)

    insights: list[OperationInsight] = []

    for bom_op_id, steps in groups.items():
        if not steps:
            continue

        first = steps[0]
        total_planned = sum(s["estimated_hours"]
                            for s in steps if s["estimated_hours"])
        total_actual = sum(s["actual_hours"]
                           for s in steps if s["actual_hours"])
        total_qty = sum(s["quantity"] for s in steps if s["quantity"])

        if total_planned <= 0 or total_actual <= 0 or total_qty <= 0:
            continue

        efficiency = total_actual / total_planned
        avg_planned_per_unit = total_planned / total_qty
        avg_actual_per_unit = total_actual / total_qty
        current_tpu = first.get(
            "current_time_per_unit") or avg_planned_per_unit

        # Recommended: weighted blend of current and actual
        # Use more weight on actual as sample count grows
        n = len(steps)
        actual_weight = min(0.9, n / (n + 5))   # asymptotes to 0.9 at large n
        recommended = (1 - actual_weight) * current_tpu + \
            actual_weight * avg_actual_per_unit
        recommended = round(recommended, 4)

        change_pct = round((recommended - current_tpu) /
                           current_tpu * 100, 1) if current_tpu else 0.0

        if n >= 10:
            confidence = "HIGH"
        elif n >= 4:
            confidence = "MEDIUM"
        else:
            confidence = "LOW"

        # Human-readable insight
        if abs(change_pct) < 3:
            insight = f"Actual throughput closely matches plan ({efficiency:.2f}× ratio). No change needed."
        elif change_pct > 0:
            insight = (
                f"Operations are taking {change_pct:.1f}% longer than planned "
                f"(efficiency {efficiency:.2f}×, {n} samples). "
                f"Recommend increasing time_per_unit from {current_tpu:.3f}h to {recommended:.3f}h "
                f"to improve schedule accuracy."
            )
        else:
            insight = (
                f"Operations are completing {abs(change_pct):.1f}% faster than planned "
                f"(efficiency {efficiency:.2f}×, {n} samples). "
                f"Recommend reducing time_per_unit from {current_tpu:.3f}h to {recommended:.3f}h "
                f"to unlock capacity."
            )

        insights.append(OperationInsight(
            operation_type=first["operation_type"],
            bom_operation_id=bom_op_id,
            operation_name=first["operation_name"],
            bom_id=first["bom_id"],
            sample_count=n,
            total_planned_hours=round(total_planned, 2),
            total_actual_hours=round(total_actual, 2),
            efficiency_ratio=round(efficiency, 3),
            avg_planned_per_unit=round(avg_planned_per_unit, 4),
            avg_actual_per_unit=round(avg_actual_per_unit, 4),
            current_time_per_unit=round(current_tpu, 4),
            recommended_time_per_unit=recommended,
            change_pct=change_pct,
            confidence=confidence,
            insight=insight,
        ))

    # Sort: largest absolute change first
    insights.sort(key=lambda i: abs(i.change_pct), reverse=True)

    total_steps = len(completed_steps)
    needs_update = [i for i in insights if abs(i.change_pct) >= 3]

    return CapacityCalibrationReport(
        generated_at=str(date.today()),
        total_steps_analysed=total_steps,
        operation_insights=insights,
        summary={
            "total_operations_analysed": len(insights),
            "operations_needing_update": len(needs_update),
            "avg_efficiency_ratio": round(
                sum(i.efficiency_ratio for i in insights) / len(insights), 3
            ) if insights else None,
            "operations_slower_than_planned": sum(1 for i in insights if i.change_pct > 3),
            "operations_faster_than_planned": sum(1 for i in insights if i.change_pct < -3),
        },
    )
