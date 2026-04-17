"""
Orders API: Sales Orders, Production Jobs, Purchase Orders.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc
from pydantic import BaseModel
from typing import Optional
from app.core.database import get_db
from app.core.auth import get_current_user
from app.core.events import broadcast
from app.models.orders import SalesOrder, SalesOrderItem, ProductionJob, ProductionStep, PurchaseOrder, PurchaseOrderItem
from app.models.master import Customer
from app.models.base_model import gen_uuid
from app.services.notifications import (
    notify_quote_sent, notify_order_confirmed,
    notify_production_started, notify_delivery_confirmed,
)
import datetime

router = APIRouter(prefix="/orders", tags=["orders"])


# ── Sales Orders ───────────────────────────────────────────────────────────

class SalesOrderItemIn(BaseModel):
    product_id: str
    bom_id: Optional[str] = None
    quantity: int
    unit_price: Optional[float] = None


class SalesOrderIn(BaseModel):
    customer_id: str
    order_number: Optional[str] = None
    status: str = "CONFIRMED"
    priority: int = 0
    requested_delivery_date: Optional[str] = None
    committed_delivery_date: Optional[str] = None
    notes: Optional[str] = None
    items: list[SalesOrderItemIn]


@router.post("/sales")
async def create_sales_order(
    data: SalesOrderIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Create a new sales order with line items. Auto-assigns BOM if not provided."""
    from app.models.master import Product, BOM
    from sqlalchemy import func

    # Auto-generate order number if not provided
    if not data.order_number:
        count_result = await db.execute(select(func.count()).select_from(SalesOrder))
        count = count_result.scalar() or 0
        data.order_number = f"SO-{datetime.date.today().year}-{count + 1:03d}"

    order = SalesOrder(
        id=gen_uuid(),
        order_number=data.order_number,
        customer_id=data.customer_id,
        status=data.status,
        priority=data.priority,
        inquiry_date=datetime.date.today(),
        requested_delivery_date=datetime.date.fromisoformat(
            data.requested_delivery_date) if data.requested_delivery_date else None,
        committed_delivery_date=datetime.date.fromisoformat(
            data.committed_delivery_date) if data.committed_delivery_date else None,
        notes=data.notes,
    )
    db.add(order)
    await db.flush()

    for item in data.items:
        # Auto-resolve BOM from product if not supplied
        bom_id = item.bom_id
        if not bom_id:
            bom_result = await db.execute(
                select(BOM).where(BOM.product_id == item.product_id,
                                  BOM.is_active == True).limit(1)
            )
            bom = bom_result.scalar_one_or_none()
            bom_id = bom.id if bom else None

        # Auto-resolve unit price from product
        unit_price = item.unit_price
        if unit_price is None:
            prod = await db.get(Product, item.product_id)
            unit_price = prod.base_price if prod else 0.0

        li = SalesOrderItem(
            id=gen_uuid(),
            order_id=order.id,
            product_id=item.product_id,
            bom_id=bom_id,
            quantity=item.quantity,
            unit_price=unit_price,
            line_total=unit_price * item.quantity,
        )
        db.add(li)

    await db.commit()
    await broadcast("plan_refresh", {"reason": "new_order_created", "order_id": order.id})
    return {"id": order.id, "order_number": order.order_number, "status": order.status}


@router.get("/sales")
async def list_sales_orders(
    status: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    query = select(SalesOrder).order_by(desc(SalesOrder.created_at))
    if status:
        query = query.where(SalesOrder.status == status)
    result = await db.execute(query)
    return result.scalars().all()


@router.get("/sales/{order_id}")
async def get_sales_order(order_id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    order = await db.get(SalesOrder, order_id)
    if not order:
        raise HTTPException(404, "Order not found")
    items_result = await db.execute(select(SalesOrderItem).where(SalesOrderItem.order_id == order_id))
    jobs_result = await db.execute(select(ProductionJob).where(ProductionJob.sales_order_id == order_id))
    return {
        "order": order,
        "items": items_result.scalars().all(),
        "production_jobs": jobs_result.scalars().all(),
    }


@router.patch("/sales/{order_id}/status")
async def update_order_status(
    order_id: str,
    status: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    order = await db.get(SalesOrder, order_id)
    if not order:
        raise HTTPException(404, "Order not found")
    order.status = status
    await db.commit()

    # Notification drafts on key transitions
    customer = await db.get(Customer, order.customer_id)
    if customer:
        if status == "QUOTED":
            await notify_quote_sent(db, order, customer)
        elif status == "CONFIRMED":
            await notify_order_confirmed(db, order, customer)
        elif status == "IN_PRODUCTION":
            # Get projected delivery from latest production job
            jobs_result = await db.execute(
                select(ProductionJob).where(
                    ProductionJob.sales_order_id == order_id)
            )
            jobs = jobs_result.scalars().all()
            ends = [j.planned_end_date for j in jobs if j.planned_end_date]
            projected = str(max(ends)) if ends else None
            await notify_production_started(db, order, customer, projected_delivery=projected)
        elif status == "DELIVERED":
            await notify_delivery_confirmed(db, order, customer)

    # Entering the active pipeline triggers a plan refresh
    if status in ("CONFIRMED", "IN_PRODUCTION", "QUOTED", "NEGOTIATION"):
        await broadcast("plan_refresh", {"reason": "order_status_changed", "order_id": order_id, "status": status})
    return {"success": True, "order_id": order_id, "status": status}


@router.patch("/sales/{order_id}/priority")
async def update_order_priority(
    order_id: str,
    priority: int,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Update the production priority of a sales order.
    Lower number = higher priority (0 = top).
    After updating, the production plan should be re-fetched.
    """
    order = await db.get(SalesOrder, order_id)
    if not order:
        raise HTTPException(404, "Order not found")
    order.priority = priority
    await db.commit()
    await broadcast("plan_refresh", {"reason": "priority_changed", "order_id": order_id, "priority": priority})
    return {"success": True, "order_id": order_id, "priority": priority}


# ── Production Jobs ────────────────────────────────────────────────────────

@router.get("/production")
async def list_production_jobs(
    status: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    query = select(ProductionJob).order_by(desc(ProductionJob.created_at))
    if status:
        query = query.where(ProductionJob.status == status)
    result = await db.execute(query)
    return result.scalars().all()


@router.get("/production/{job_id}")
async def get_production_job(job_id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    job = await db.get(ProductionJob, job_id)
    if not job:
        raise HTTPException(404, "Job not found")
    steps_result = await db.execute(
        select(ProductionStep).where(ProductionStep.job_id ==
                                     job_id).order_by(ProductionStep.sequence)
    )
    return {"job": job, "steps": steps_result.scalars().all()}


# ── Purchase Orders ────────────────────────────────────────────────────────

@router.get("/purchase")
async def list_purchase_orders(
    status: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    query = select(PurchaseOrder).order_by(desc(PurchaseOrder.created_at))
    if status:
        query = query.where(PurchaseOrder.status == status)
    result = await db.execute(query)
    return result.scalars().all()


@router.get("/purchase/{po_id}")
async def get_purchase_order(po_id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    po = await db.get(PurchaseOrder, po_id)
    if not po:
        raise HTTPException(404, "PO not found")
    items_result = await db.execute(select(PurchaseOrderItem).where(PurchaseOrderItem.po_id == po_id))
    return {"po": po, "items": items_result.scalars().all()}


@router.patch("/purchase/{po_id}/status")
async def update_po_status(
    po_id: str,
    status: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    po = await db.get(PurchaseOrder, po_id)
    if not po:
        raise HTTPException(404, "PO not found")
    po.status = status
    if status == "DELIVERED":
        po.actual_delivery_date = datetime.date.today()
    await db.commit()
    return {"success": True, "po_id": po_id, "status": status}
