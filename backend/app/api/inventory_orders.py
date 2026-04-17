"""
Inventory Orders API: warehouse-facing timber purchase orders with reconciliation and suspense management.

IMPORTANT: Specific routes (/suspense/...) are declared BEFORE wildcard routes (/{id}/...)
to prevent FastAPI from matching 'suspense' as an order ID.
"""
import datetime
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from pydantic import BaseModel
from typing import Optional
from app.core.database import get_db
from app.core.auth import get_current_user
from app.models.inventory_orders import InventoryOrder, InventoryOrderItem, ItemSuspense, SuspenseAction
from app.models.inventory import Inventory, WastageLog
from app.models.master import Material
from app.models.base_model import gen_uuid

router = APIRouter(prefix="/inventory-orders", tags=["inventory-orders"])

LOCKED_STATUSES = {"ORDERED", "PARTIALLY_RECEIVED", "RECEIVED"}


def _compute_cft(length_mm: float, width_mm: float, thickness_mm: float, quantity: int) -> float:
    return (length_mm * width_mm * thickness_mm) / 1_728_000 * quantity


async def _next_order_number(db: AsyncSession) -> str:
    today = datetime.date.today().strftime("%Y%m%d")
    prefix = f"INV-{today}-"
    result = await db.execute(
        select(func.count()).select_from(InventoryOrder).where(
            InventoryOrder.order_number.like(f"{prefix}%"))
    )
    count = result.scalar() or 0
    return f"{prefix}{count + 1:03d}"


async def _resolve_or_create_material(
    db: AsyncSession, wood_code: str, length_mm: float,
    width_mm: float, thickness_mm: float, ht_nt: str
) -> Material:
    l_r, w_r, t_r = round(length_mm), round(width_mm), round(thickness_mm)
    mat_name = f"{wood_code}-{l_r:04d}-{w_r:03d}-{t_r:03d}-{ht_nt}"
    mat_result = await db.execute(
        select(Material).where(Material.name ==
                               mat_name, Material.is_active == True)
    )
    mat = mat_result.scalar_one_or_none()
    if not mat:
        mat = Material(
            id=gen_uuid(), name=mat_name, species=wood_code,
            material_type="TIMBER", unit="CFT",
            length_mm=length_mm, width_mm=width_mm, thickness_mm=thickness_mm,
            heat_treated=(ht_nt == "HT"), is_active=True,
        )
        db.add(mat)
        await db.flush()
    return mat


async def _add_to_inventory(db: AsyncSession, mat: Material, cft: float) -> None:
    inv_result = await db.execute(select(Inventory).where(Inventory.material_id == mat.id))
    inv = inv_result.scalar_one_or_none()
    if inv:
        inv.quantity_available += cft
    else:
        db.add(Inventory(
            id=gen_uuid(), material_id=mat.id,
            quantity_available=cft, quantity_reserved=0.0,
            quantity_in_seasoning=0.0, unit="CFT",
        ))


# ── Pydantic schemas ────────────────────────────────────────────────────────

class OrderItemIn(BaseModel):
    wood_code: str
    length_mm: float
    width_mm: float
    thickness_mm: float
    ht_nt: str
    quantity: int
    notes: Optional[str] = None


class OrderIn(BaseModel):
    supplier_ref: Optional[str] = None
    order_date: str
    expected_delivery_date: Optional[str] = None
    notes: Optional[str] = None
    items: list[OrderItemIn]


class ReconcileItemIn(BaseModel):
    item_id: str
    received_quantity: int


class AdditionalItemIn(BaseModel):
    wood_code: str
    length_mm: float
    width_mm: float
    thickness_mm: float
    ht_nt: str
    quantity: int
    notes: Optional[str] = None


class ReconcileIn(BaseModel):
    items: list[ReconcileItemIn]
    additional_items: list[AdditionalItemIn] = []


class SuspenseActionIn(BaseModel):
    action_type: str          # WRITE_OFF, ACTION_TAKEN, or PARTIAL_RECEIPT
    action_date: str
    description: str
    actioned_by: str
    received_quantity: Optional[int] = None


# ── Collection routes (must come before /{id} wildcards) ───────────────────

@router.get("")
async def list_orders(
    status: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    q = select(InventoryOrder)
    if status:
        q = q.where(InventoryOrder.status == status)
    result = await db.execute(q.order_by(InventoryOrder.created_at.desc()))
    orders = result.scalars().all()
    out = []
    for o in orders:
        items_count = await db.execute(
            select(func.count()).select_from(InventoryOrderItem).where(
                InventoryOrderItem.order_id == o.id)
        )
        out.append({
            "id": o.id, "order_number": o.order_number, "supplier_ref": o.supplier_ref,
            "order_date": str(o.order_date),
            "expected_delivery_date": str(o.expected_delivery_date) if o.expected_delivery_date else None,
            "status": o.status, "notes": o.notes, "item_count": items_count.scalar(),
        })
    return out


@router.post("")
async def create_order(
    data: OrderIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    if not data.items:
        raise HTTPException(422, "At least one item is required")
    for i, item in enumerate(data.items):
        for dim_name, dim_val in [("length_mm", item.length_mm), ("width_mm", item.width_mm), ("thickness_mm", item.thickness_mm)]:
            if dim_val <= 0:
                raise HTTPException(
                    422, f"Item {i + 1}: {dim_name} must be > 0")

    order_number = await _next_order_number(db)
    order = InventoryOrder(
        id=gen_uuid(), order_number=order_number,
        supplier_ref=data.supplier_ref,
        order_date=datetime.date.fromisoformat(data.order_date),
        expected_delivery_date=datetime.date.fromisoformat(
            data.expected_delivery_date) if data.expected_delivery_date else None,
        status="DRAFT", notes=data.notes,
    )
    db.add(order)
    await db.flush()

    for item in data.items:
        cft = _compute_cft(item.length_mm, item.width_mm,
                           item.thickness_mm, item.quantity)
        db.add(InventoryOrderItem(
            id=gen_uuid(), order_id=order.id,
            wood_code=item.wood_code, length_mm=item.length_mm,
            width_mm=item.width_mm, thickness_mm=item.thickness_mm,
            ht_nt=item.ht_nt, quantity=item.quantity,
            ordered_cft=round(cft, 6), notes=item.notes,
        ))

    await db.commit()
    return {"id": order.id, "order_number": order_number}


# ── Suspense routes (BEFORE /{id} wildcards) ───────────────────────────────

@router.get("/suspense/list")
async def list_suspense(
    status: Optional[str] = None,
    wood_code: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    q = select(ItemSuspense)
    if status:
        q = q.where(ItemSuspense.status == status)
    if wood_code:
        q = q.where(ItemSuspense.wood_code == wood_code)
    result = await db.execute(q.order_by(ItemSuspense.created_at.desc()))
    records = result.scalars().all()

    open_total_result = await db.execute(
        select(func.sum(ItemSuspense.cft_difference)).where(
            ItemSuspense.status == "OPEN")
    )
    total_open_cft = open_total_result.scalar() or 0.0

    enriched = []
    for r in records:
        order = await db.get(InventoryOrder, r.order_id)
        item = await db.get(InventoryOrderItem, r.order_item_id)
        actions_result = await db.execute(
            select(SuspenseAction).where(
                SuspenseAction.suspense_id == r.id
            ).order_by(SuspenseAction.created_at)
        )
        actions = [
            {"action_type": a.action_type, "action_date": str(a.action_date),
             "description": a.description, "actioned_by": a.actioned_by,
             "received_quantity": a.received_quantity, "cft_added": a.cft_added}
            for a in actions_result.scalars().all()
        ]
        all_items_result = await db.execute(
            select(InventoryOrderItem).where(
                InventoryOrderItem.order_id == r.order_id)
        )
        # Fetch all suspense records for this order to enrich order_items context
        all_suspense_result = await db.execute(
            select(ItemSuspense).where(ItemSuspense.order_id == r.order_id)
        )
        suspense_by_item_id = {
            s.order_item_id: {"suspense_id": s.id, "suspense_status": s.status}
            for s in all_suspense_result.scalars().all()
        }
        order_items_context = [
            {
                "id": oi.id, "wood_code": oi.wood_code,
                "length_mm": oi.length_mm, "width_mm": oi.width_mm,
                "thickness_mm": oi.thickness_mm, "ht_nt": oi.ht_nt,
                "quantity": oi.quantity, "ordered_cft": oi.ordered_cft,
                "received_quantity": oi.received_quantity,
                "received_cft": oi.received_cft, "notes": oi.notes,
                **suspense_by_item_id.get(oi.id, {"suspense_id": None, "suspense_status": None}),
            }
            for oi in all_items_result.scalars().all()
        ]

        # Order-level total open CFT diff
        order_open_diff_result = await db.execute(
            select(func.sum(ItemSuspense.cft_difference)).where(
                ItemSuspense.order_id == r.order_id,
                ItemSuspense.status == "OPEN",
            )
        )
        order_open_cft_diff = order_open_diff_result.scalar() or 0.0

        enriched.append({
            "id": r.id,
            "order_id": r.order_id,
            "order_number": order.order_number if order else r.order_id,
            "order_item_id": r.order_item_id,
            "wood_code": r.wood_code,
            "ht_nt": r.ht_nt,
            "length_mm": item.length_mm if item else None,
            "width_mm": item.width_mm if item else None,
            "thickness_mm": item.thickness_mm if item else None,
            "ordered_quantity": item.quantity if item else None,
            "received_quantity": item.received_quantity if item else None,
            "ordered_cft": r.ordered_cft,
            "received_cft": r.received_cft,
            "cft_difference": r.cft_difference,
            "order_open_cft_diff": round(order_open_cft_diff, 4),
            "status": r.status,
            "created_at": str(r.created_at),
            "actions": actions,
            "order_items": order_items_context,
        })

    return {"records": enriched, "total_open_cft": round(total_open_cft, 4)}


@router.post("/suspense/{suspense_id}/action")
async def record_suspense_action(
    suspense_id: str,
    data: SuspenseActionIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    suspense = await db.get(ItemSuspense, suspense_id)
    if not suspense:
        raise HTTPException(404, "Suspense record not found")
    if suspense.status in ("WRITTEN_OFF", "RESOLVED"):
        raise HTTPException(409, f"Suspense is already {suspense.status}.")

    action = SuspenseAction(
        id=gen_uuid(), suspense_id=suspense_id,
        action_type=data.action_type,
        action_date=datetime.date.fromisoformat(data.action_date),
        description=data.description,
        actioned_by=data.actioned_by,
    )
    db.add(action)

    # Compute order-level total open CFT BEFORE marking anything written off
    if data.action_type == "WRITE_OFF":
        order_total_diff_result = await db.execute(
            select(func.sum(ItemSuspense.cft_difference)).where(
                ItemSuspense.order_id == suspense.order_id,
                ItemSuspense.status == "OPEN",
            )
        )
        order_total_diff = round(
            float(order_total_diff_result.scalar() or suspense.cft_difference), 6)
        action.cft_added = -order_total_diff  # negative = written off
        db.add(WastageLog(
            id=gen_uuid(), material_id=None,
            wastage_type="SUSPENSE_WRITEOFF",
            quantity_cft=order_total_diff,
            log_date=datetime.date.fromisoformat(data.action_date),
            notes=f"Suspense write-off for order {suspense.order_id}: {data.description}",
        ))
        # Mark this and all other open suspense items on the order as written off
        all_open_result = await db.execute(
            select(ItemSuspense).where(
                ItemSuspense.order_id == suspense.order_id,
                ItemSuspense.status == "OPEN",
            )
        )
        for s in all_open_result.scalars().all():
            s.status = "WRITTEN_OFF"

    elif data.action_type == "PARTIAL_RECEIPT":
        if not data.received_quantity or data.received_quantity <= 0:
            raise HTTPException(
                422, "received_quantity must be > 0 for PARTIAL_RECEIPT")
        item = await db.get(InventoryOrderItem, suspense.order_item_id)
        if not item:
            raise HTTPException(404, "Order item not found")
        extra_cft = round(_compute_cft(
            item.length_mm, item.width_mm, item.thickness_mm, data.received_quantity), 6)
        mat = await _resolve_or_create_material(
            db, suspense.wood_code, item.length_mm, item.width_mm, item.thickness_mm, suspense.ht_nt)
        await _add_to_inventory(db, mat, extra_cft)
        item.received_quantity = (
            item.received_quantity or 0) + data.received_quantity
        item.received_cft = (item.received_cft or 0.0) + extra_cft
        suspense.received_cft = (suspense.received_cft or 0.0) + extra_cft
        suspense.cft_difference = round(
            suspense.ordered_cft - suspense.received_cft, 6)
        if abs(suspense.cft_difference) <= 0.0001:
            suspense.status = "RESOLVED"
        action.received_quantity = data.received_quantity
        action.cft_added = extra_cft

    elif data.action_type == "ACTION_TAKEN":
        suspense.status = "RESOLVED"

    else:
        raise HTTPException(
            422, "action_type must be WRITE_OFF, PARTIAL_RECEIPT, or ACTION_TAKEN")

    await db.flush()

    # Auto-flip order to RECEIVED when all suspense items are closed
    open_count_result = await db.execute(
        select(func.count()).select_from(ItemSuspense).where(
            ItemSuspense.order_id == suspense.order_id,
            ItemSuspense.status == "OPEN",
        )
    )
    if (open_count_result.scalar() or 0) == 0:
        order = await db.get(InventoryOrder, suspense.order_id)
        if order and order.status == "PARTIALLY_RECEIVED":
            order.status = "RECEIVED"

    await db.commit()
    return {"success": True, "new_status": suspense.status, "cft_difference": suspense.cft_difference}


# ── Wildcard order routes (AFTER specific routes) ──────────────────────────

@router.get("/{id}/detail")
async def get_order_detail(
    id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Full order detail with items, suspense records, and audit trail."""
    order = await db.get(InventoryOrder, id)
    if not order:
        raise HTTPException(404, "Order not found")

    items_result = await db.execute(
        select(InventoryOrderItem).where(InventoryOrderItem.order_id == id)
    )
    items = items_result.scalars().all()

    suspense_result = await db.execute(
        select(ItemSuspense).where(ItemSuspense.order_id == id)
        .order_by(ItemSuspense.created_at)
    )
    suspense_records = suspense_result.scalars().all()

    enriched_suspense = []
    for s in suspense_records:
        item = await db.get(InventoryOrderItem, s.order_item_id)
        actions_result = await db.execute(
            select(SuspenseAction).where(SuspenseAction.suspense_id == s.id)
            .order_by(SuspenseAction.created_at)
        )
        actions = [
            {"action_type": a.action_type, "action_date": str(a.action_date),
             "description": a.description, "actioned_by": a.actioned_by,
             "received_quantity": a.received_quantity, "cft_added": a.cft_added}
            for a in actions_result.scalars().all()
        ]
        enriched_suspense.append({
            "id": s.id,
            "wood_code": s.wood_code, "ht_nt": s.ht_nt,
            "length_mm": item.length_mm if item else None,
            "width_mm": item.width_mm if item else None,
            "thickness_mm": item.thickness_mm if item else None,
            "ordered_quantity": item.quantity if item else None,
            "received_quantity": item.received_quantity if item else None,
            "ordered_cft": s.ordered_cft, "received_cft": s.received_cft,
            "cft_difference": s.cft_difference, "status": s.status,
            "actions": actions,
        })

    return {
        "id": order.id,
        "order_number": order.order_number,
        "supplier_ref": order.supplier_ref,
        "order_date": str(order.order_date),
        "expected_delivery_date": str(order.expected_delivery_date) if order.expected_delivery_date else None,
        "status": order.status,
        "notes": order.notes,
        "items": [
            {
                "id": it.id, "wood_code": it.wood_code,
                "length_mm": it.length_mm, "width_mm": it.width_mm,
                "thickness_mm": it.thickness_mm, "ht_nt": it.ht_nt,
                "quantity": it.quantity, "ordered_cft": it.ordered_cft,
                "received_quantity": it.received_quantity,
                "received_cft": it.received_cft, "notes": it.notes,
            }
            for it in items
        ],
        "suspense": enriched_suspense,
    }


@router.get("/{id}")
async def get_order(
    id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    order = await db.get(InventoryOrder, id)
    if not order:
        raise HTTPException(404, "Order not found")
    items_result = await db.execute(
        select(InventoryOrderItem).where(InventoryOrderItem.order_id == id)
    )
    return {"order": order, "items": items_result.scalars().all()}


@router.patch("/{id}/status")
async def update_status(
    id: str, status: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    order = await db.get(InventoryOrder, id)
    if not order:
        raise HTTPException(404, "Order not found")
    if order.status in LOCKED_STATUSES and status not in ("CANCELLED",):
        raise HTTPException(
            409, f"Cannot change status from {order.status} to {status}.")
    order.status = status
    await db.commit()
    return {"success": True}


@router.delete("/{id}")
async def delete_order(
    id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    order = await db.get(InventoryOrder, id)
    if not order:
        raise HTTPException(404, "Order not found")
    if order.status in LOCKED_STATUSES:
        raise HTTPException(
            409, f"Cannot delete order with status {order.status}. Cancel it instead.")
    items_result = await db.execute(
        select(InventoryOrderItem).where(InventoryOrderItem.order_id == id)
    )
    for item in items_result.scalars().all():
        await db.delete(item)
    await db.delete(order)
    await db.commit()
    return {"success": True}


@router.post("/{id}/save-draft")
async def save_reconcile_draft(
    id: str, data: ReconcileIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Save received quantities as a draft without committing inventory or changing order status."""
    order = await db.get(InventoryOrder, id)
    if not order:
        raise HTTPException(404, "Order not found")
    if order.status not in ("ORDERED", "DRAFT"):
        raise HTTPException(
            409, f"Order must be ORDERED or DRAFT to save draft. Current: {order.status}")

    reconcile_map = {r.item_id: r for r in data.items}
    items_result = await db.execute(
        select(InventoryOrderItem).where(InventoryOrderItem.order_id == id)
    )
    items = items_result.scalars().all()

    for item in items:
        rec = reconcile_map.get(item.id)
        if not rec:
            continue
        received_cft = round(_compute_cft(
            item.length_mm, item.width_mm, item.thickness_mm, rec.received_quantity), 6)
        item.received_cft = received_cft
        item.received_quantity = rec.received_quantity

    for extra in data.additional_items:
        if extra.quantity <= 0:
            continue
        extra_cft = round(_compute_cft(
            extra.length_mm, extra.width_mm, extra.thickness_mm, extra.quantity), 6)
        db.add(InventoryOrderItem(
            id=gen_uuid(), order_id=id,
            wood_code=extra.wood_code, length_mm=extra.length_mm,
            width_mm=extra.width_mm, thickness_mm=extra.thickness_mm,
            ht_nt=extra.ht_nt, quantity=extra.quantity,
            ordered_cft=0.0, received_cft=extra_cft,
            received_quantity=extra.quantity,
            notes=f"[ADDITIONAL] {extra.notes or ''}".strip(),
        ))

    await db.commit()
    return {"success": True}


@router.post("/{id}/reconcile")
async def reconcile_order(
    id: str, data: ReconcileIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    order = await db.get(InventoryOrder, id)
    if not order:
        raise HTTPException(404, "Order not found")
    if order.status != "ORDERED":
        raise HTTPException(
            409, f"Order must be ORDERED to reconcile. Current: {order.status}")

    reconcile_map = {r.item_id: r for r in data.items}
    items_result = await db.execute(
        select(InventoryOrderItem).where(InventoryOrderItem.order_id == id)
    )
    items = items_result.scalars().all()
    has_suspense = False

    for item in items:
        rec = reconcile_map.get(item.id)
        if not rec:
            continue
        received_cft = round(_compute_cft(
            item.length_mm, item.width_mm, item.thickness_mm, rec.received_quantity), 6)
        item.received_cft = received_cft
        item.received_quantity = rec.received_quantity
        mat = await _resolve_or_create_material(
            db, item.wood_code, item.length_mm, item.width_mm, item.thickness_mm, item.ht_nt)
        await _add_to_inventory(db, mat, received_cft)
        diff = round(item.ordered_cft - received_cft, 6)
        if abs(diff) > 0.0001:
            has_suspense = True
            db.add(ItemSuspense(
                id=gen_uuid(), order_item_id=item.id, order_id=id,
                wood_code=item.wood_code, ht_nt=item.ht_nt,
                ordered_cft=item.ordered_cft, received_cft=received_cft,
                cft_difference=diff, status="OPEN",
            ))

    for extra in data.additional_items:
        if extra.quantity <= 0:
            continue
        extra_cft = round(_compute_cft(
            extra.length_mm, extra.width_mm, extra.thickness_mm, extra.quantity), 6)
        mat = await _resolve_or_create_material(
            db, extra.wood_code, extra.length_mm, extra.width_mm, extra.thickness_mm, extra.ht_nt)
        await _add_to_inventory(db, mat, extra_cft)
        db.add(InventoryOrderItem(
            id=gen_uuid(), order_id=id,
            wood_code=extra.wood_code, length_mm=extra.length_mm,
            width_mm=extra.width_mm, thickness_mm=extra.thickness_mm,
            ht_nt=extra.ht_nt, quantity=extra.quantity,
            ordered_cft=0.0, received_cft=extra_cft,
            received_quantity=extra.quantity,
            notes=f"[ADDITIONAL] {extra.notes or ''}".strip(),
        ))

    order.status = "PARTIALLY_RECEIVED" if has_suspense else "RECEIVED"
    await db.commit()
    return {"success": True, "status": order.status, "has_suspense": has_suspense}
