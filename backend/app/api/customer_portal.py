"""
Customer Portal API — no auth required, token-based per order.
GET  /portal/order/{order_number}?token={token}  — order status + timeline
POST /portal/order/{order_number}/token           — generate/refresh portal token (internal, requires auth)
"""
from __future__ import annotations

import hashlib
import hmac
from datetime import date, datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.models.master import Customer
from app.models.orders import (
    ProductionJob, ProductionStep, SalesOrder, SalesOrderItem,
)

router = APIRouter(prefix="/portal", tags=["customer-portal"])

# ── Token helpers ──────────────────────────────────────────────────────────


def _make_token(order_id: str) -> str:
    """Deterministic HMAC token derived from order_id + secret."""
    return hmac.new(
        settings.SECRET_KEY.encode(),
        order_id.encode(),
        hashlib.sha256,
    ).hexdigest()[:24]


def _verify_token(order_id: str, token: str) -> bool:
    expected = _make_token(order_id)
    return hmac.compare_digest(expected, token)


# ── Status timeline helper ─────────────────────────────────────────────────

_STATUS_STEPS = [
    ("INQUIRY",       "Inquiry Received"),
    ("QUOTED",        "Quote Sent"),
    ("NEGOTIATION",   "Under Negotiation"),
    ("CONFIRMED",     "Order Confirmed"),
    ("IN_PRODUCTION", "In Production"),
    ("DELIVERED",     "Delivered"),
]

_STATUS_ORDER = {s: i for i, (s, _) in enumerate(_STATUS_STEPS)}


def _build_timeline(order: SalesOrder) -> list[dict]:
    current_idx = _STATUS_ORDER.get(order.status, 0)
    timeline = []
    for idx, (status, label) in enumerate(_STATUS_STEPS):
        if status == "CANCELLED":
            continue
        state = "completed" if idx < current_idx else (
            "current" if idx == current_idx else "upcoming")
        if order.status == "CANCELLED":
            state = "cancelled" if idx >= current_idx else "completed"
        timeline.append({"status": status, "label": label, "state": state})
    return timeline


# ── Endpoints ──────────────────────────────────────────────────────────────

@router.get("/order/{order_number}")
async def get_order_status(
    order_number: str,
    token: str = Query(...),
    db: AsyncSession = Depends(get_db),
):
    """Public endpoint — customer tracks their order using order number + token."""
    result = await db.execute(
        select(SalesOrder).where(SalesOrder.order_number == order_number)
    )
    order = result.scalar_one_or_none()
    if not order:
        raise HTTPException(404, "Order not found")

    if not _verify_token(order.id, token):
        raise HTTPException(403, "Invalid or expired tracking token")

    # Customer info
    customer = await db.get(Customer, order.customer_id)

    # Line items
    items_result = await db.execute(
        select(SalesOrderItem).where(SalesOrderItem.order_id == order.id)
    )
    items = items_result.scalars().all()

    # Production jobs + steps
    jobs_result = await db.execute(
        select(ProductionJob).where(ProductionJob.sales_order_id == order.id)
    )
    jobs = jobs_result.scalars().all()

    production_summary = []
    for job in jobs:
        steps_result = await db.execute(
            select(ProductionStep)
            .where(ProductionStep.job_id == job.id)
            .order_by(ProductionStep.sequence)
        )
        steps = steps_result.scalars().all()
        completed_steps = sum(1 for s in steps if s.status == "COMPLETED")
        production_summary.append({
            "job_number": job.job_number,
            "status": job.status,
            "quantity": job.quantity,
            "planned_start": str(job.planned_start_date) if job.planned_start_date else None,
            "planned_end": str(job.planned_end_date) if job.planned_end_date else None,
            "actual_end": str(job.actual_end_date) if job.actual_end_date else None,
            "progress_pct": round(completed_steps / len(steps) * 100) if steps else 0,
            "current_step": next(
                (s.operation_name for s in steps if s.status == "IN_PROGRESS"),
                next((s.operation_name for s in steps if s.status == "PENDING"), None)
            ),
        })

    # Delivery date logic
    committed = order.committed_delivery_date
    projected = None
    if jobs:
        ends = [j.planned_end_date for j in jobs if j.planned_end_date]
        if ends:
            projected = str(max(ends))

    today = date.today()
    days_to_delivery = None
    delivery_date_str = None
    if committed:
        days_to_delivery = (committed - today).days
        delivery_date_str = str(committed)
    elif projected:
        delivery_date_str = projected

    return {
        "order_number": order.order_number,
        "customer_name": customer.name if customer else "—",
        "status": order.status,
        "status_label": dict(_STATUS_STEPS).get(order.status, order.status),
        "timeline": _build_timeline(order),
        "items": [
            {
                "quantity": item.quantity,
                "notes": item.notes,
            }
            for item in items
        ],
        "dates": {
            "inquiry_date": str(order.inquiry_date) if order.inquiry_date else None,
            "quoted_date": str(order.quoted_date) if order.quoted_date else None,
            "requested_delivery": str(order.requested_delivery_date) if order.requested_delivery_date else None,
            "committed_delivery": str(committed) if committed else None,
            "projected_delivery": projected,
            "actual_delivery": str(order.actual_delivery_date) if order.actual_delivery_date else None,
        },
        "days_to_delivery": days_to_delivery,
        "delivery_date": delivery_date_str,
        "production": production_summary,
        "notes": order.notes,
    }


@router.post("/order/{order_number}/token")
async def generate_portal_token(
    order_number: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Internal — generate a shareable tracking link for a customer order."""
    result = await db.execute(
        select(SalesOrder).where(SalesOrder.order_number == order_number)
    )
    order = result.scalar_one_or_none()
    if not order:
        raise HTTPException(404, "Order not found")

    token = _make_token(order.id)
    tracking_url = f"/track/{order_number}?token={token}"
    return {
        "order_number": order_number,
        "token": token,
        "tracking_url": tracking_url,
        "share_url": f"http://localhost:3000{tracking_url}",
    }
