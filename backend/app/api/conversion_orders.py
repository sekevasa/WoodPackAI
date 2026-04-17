"""
Conversion Order API — create, approve, execute steps, complete.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from pydantic import BaseModel
from typing import Optional
import datetime

from app.core.database import get_db
from app.core.auth import get_current_user
from app.core.events import broadcast
from app.models.conversion_order import (
    ConversionOrder, ConversionInputLot, ConversionStep,
    ConversionOutputPiece, ConversionOrderDependency,
)
from app.models.inventory import Inventory
from app.models.master import Material
from app.models.orders import SalesOrder
from app.models.base_model import gen_uuid

router = APIRouter(prefix="/conversion-orders", tags=["conversion-orders"])


# ── Schemas ────────────────────────────────────────────────────────────────

class InputLotIn(BaseModel):
    inventory_id: Optional[str] = None
    material_id: Optional[str] = None
    material_name: str
    length_mm: float
    width_mm: float
    thickness_mm: float
    qty_pcs: int = 1
    qty_cft: float


class StepIn(BaseModel):
    input_lot_index: int            # index into input_lots array
    sequence: int
    operation: str                  # HT | CUT_LENGTH | CUT_WIDTH | CUT_THICKNESS | PLANE
    input_length_mm: float
    input_width_mm: float
    input_thickness_mm: float
    input_qty: int = 1
    input_cft: float = 0.0
    output_cft: float = 0.0
    num_cuts: int = 0
    kerf_loss_cft: float = 0.0
    size_waste_cft: float = 0.0
    kerf_mm: float = 3.0


class OutputPieceIn(BaseModel):
    step_index: int                 # index into steps array
    input_lot_index: int
    length_mm: float
    width_mm: float
    thickness_mm: float
    qty: int = 1
    classification: str             # BOM_SIZE | MATERIAL | SCRAP | RAW
    tag: Optional[str] = None       # display label: "Raw", "BOM_SIZE", "SCRAP"
    bom_piece_key: Optional[str] = None
    heat_treated: bool = False
    volume_cft: float = 0.0


class ConversionOrderIn(BaseModel):
    scenario_id: Optional[str] = None
    source: str = "MANUAL"
    planning_horizon_days: Optional[int] = None
    notes: Optional[str] = None
    kerf_mm: float = 3.0            # configurable kerf blade width
    input_lots: list[InputLotIn]
    steps: list[StepIn]
    output_pieces: list[OutputPieceIn]
    dependent_order_ids: list[str] = []


class StepCompleteIn(BaseModel):
    actual_loss_cft: float = 0.0
    actual_input_cft: Optional[float] = None
    actual_output_cft: Optional[float] = None
    output_adjustments: list[dict] = []
    # [{output_piece_id, actual_qty, ?reclassify_to, ?new_length_mm, ?new_width_mm, ?new_thickness_mm}]
    # reclassify_to: "SCRAP" | "BOM_SIZE" — user can reclassify a piece
    additional_scrap: list[dict] = []
    # [{length_mm, width_mm, thickness_mm, qty, reason}] — extra scrap from breakage/knots
    notes: Optional[str] = None


# ── List / Get ─────────────────────────────────────────────────────────────

@router.get("")
async def list_conversion_orders(
    status: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    q = select(ConversionOrder).order_by(ConversionOrder.created_at.desc())
    if status:
        q = q.where(ConversionOrder.status == status.upper())
    result = await db.execute(q)
    return [
        {
            "id": o.id, "order_number": o.order_number, "status": o.status,
            "source": o.source, "scenario_id": o.scenario_id,
            "total_input_cft": o.total_input_cft, "total_output_cft": o.total_output_cft,
            "total_waste_pct": o.total_waste_pct, "total_operations": o.total_operations,
            "created_at": str(o.created_at),
            "approved_at": str(o.approved_at) if o.approved_at else None,
        }
        for o in result.scalars()
    ]


@router.get("/{id}")
async def get_conversion_order(
    id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    order = await db.get(ConversionOrder, id)
    if not order:
        raise HTTPException(404, "Not found")

    inputs = (await db.execute(
        select(ConversionInputLot).where(
            ConversionInputLot.conversion_order_id == id)
    )).scalars().all()

    steps = (await db.execute(
        select(ConversionStep).where(ConversionStep.conversion_order_id == id)
        .order_by(ConversionStep.sequence)
    )).scalars().all()

    outputs = (await db.execute(
        select(ConversionOutputPiece).where(
            ConversionOutputPiece.conversion_order_id == id)
    )).scalars().all()

    deps = (await db.execute(
        select(ConversionOrderDependency).where(
            ConversionOrderDependency.conversion_order_id == id)
    )).scalars().all()

    return {
        "order": {
            "id": order.id, "order_number": order.order_number, "status": order.status,
            "source": order.source, "scenario_id": order.scenario_id,
            "notes": order.notes, "kerf_mm": order.kerf_mm,
            "total_input_cft": order.total_input_cft, "total_output_cft": order.total_output_cft,
            "total_kerf_waste_cft": order.total_kerf_waste_cft,
            "total_size_waste_cft": order.total_size_waste_cft,
            "total_waste_pct": order.total_waste_pct,
            "total_operations": order.total_operations,
            "approved_at": str(order.approved_at) if order.approved_at else None,
            "completed_at": str(order.completed_at) if order.completed_at else None,
        },
        "input_lots": [
            {
                "id": i.id, "inventory_id": i.inventory_id, "material_name": i.material_name,
                "length_mm": i.length_mm, "width_mm": i.width_mm, "thickness_mm": i.thickness_mm,
                "qty_pcs": i.qty_pcs, "qty_cft": i.qty_cft, "blocked": i.blocked,
            }
            for i in inputs
        ],
        "steps": [
            {
                "id": s.id, "sequence": s.sequence, "operation": s.operation,
                "status": s.status, "input_lot_id": s.input_lot_id,
                "input_length_mm": s.input_length_mm, "input_width_mm": s.input_width_mm,
                "input_thickness_mm": s.input_thickness_mm, "input_qty": s.input_qty,
                "input_cft": s.input_cft, "output_cft": s.output_cft,
                "num_cuts": s.num_cuts, "kerf_loss_cft": s.kerf_loss_cft,
                "size_waste_cft": s.size_waste_cft, "kerf_mm": s.kerf_mm,
                "actual_loss_cft": s.actual_loss_cft,
                "actual_input_cft": s.actual_input_cft,
                "actual_output_cft": s.actual_output_cft,
                "completed_at": str(s.completed_at) if s.completed_at else None,
                "notes": s.notes,
            }
            for s in steps
        ],
        "output_pieces": [
            {
                "id": o.id, "step_id": o.step_id, "input_lot_id": o.input_lot_id,
                "length_mm": o.length_mm, "width_mm": o.width_mm, "thickness_mm": o.thickness_mm,
                "qty": o.qty, "actual_qty": o.actual_qty,
                "classification": o.classification, "tag": o.tag,
                "bom_piece_key": o.bom_piece_key,
                "heat_treated": o.heat_treated, "volume_cft": o.volume_cft,
                "added_to_inventory": o.added_to_inventory,
            }
            for o in outputs
        ],
        "dependencies": [
            {
                "id": d.id, "sales_order_id": d.sales_order_id,
                "bom_piece_key": d.bom_piece_key, "qty_needed": d.qty_needed,
                "fulfilled": d.fulfilled,
            }
            for d in deps
        ],
    }


# ── Create ─────────────────────────────────────────────────────────────────

async def _next_order_number(db: AsyncSession) -> str:
    result = await db.scalar(
        select(func.count()).select_from(ConversionOrder)
    )
    return f"CONV-{(result or 0) + 1:04d}"


@router.post("")
async def create_conversion_order(
    data: ConversionOrderIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Create a conversion order (OPEN). Immediately blocks input inventory and projects output."""
    order_number = await _next_order_number(db)

    # Compute aggregate metrics
    total_input = sum(i.qty_cft for i in data.input_lots)
    total_kerf = sum(s.kerf_loss_cft for s in data.steps)
    bom_outputs = [
        o for o in data.output_pieces if o.classification == "BOM_SIZE"]
    total_output = sum(o.volume_cft for o in bom_outputs)
    total_size_waste = sum(
        o.volume_cft for o in data.output_pieces if o.classification == "SCRAP")
    total_waste = total_kerf + total_size_waste
    waste_pct = round(total_waste / total_input * 100, 2) if total_input else 0
    unique_ops = len(set(s.operation for s in data.steps))

    order = ConversionOrder(
        id=gen_uuid(), order_number=order_number,
        status="OPEN", scenario_id=data.scenario_id,
        source=data.source, planning_horizon_days=data.planning_horizon_days,
        notes=data.notes, kerf_mm=data.kerf_mm,
        approved_by=user.get("email"),
        approved_at=datetime.datetime.utcnow(),
        total_input_cft=round(total_input, 4),
        total_output_cft=round(total_output, 4),
        total_kerf_waste_cft=round(total_kerf, 4),
        total_size_waste_cft=round(total_size_waste, 4),
        total_waste_pct=waste_pct,
        total_operations=unique_ops,
    )
    db.add(order)
    await db.flush()

    # Input lots — immediately block inventory
    lot_ids = []
    for il in data.input_lots:
        lot = ConversionInputLot(
            id=gen_uuid(), conversion_order_id=order.id,
            inventory_id=il.inventory_id, material_id=il.material_id,
            material_name=il.material_name,
            length_mm=il.length_mm, width_mm=il.width_mm, thickness_mm=il.thickness_mm,
            qty_pcs=il.qty_pcs, qty_cft=il.qty_cft, blocked=True,
        )
        db.add(lot)
        await db.flush()
        lot_ids.append(lot.id)
        # Block inventory
        if il.inventory_id:
            inv = await db.get(Inventory, il.inventory_id)
            if inv:
                inv.quantity_reserved += il.qty_cft

    # Steps
    step_ids = []
    for s in data.steps:
        lot_id = lot_ids[s.input_lot_index] if s.input_lot_index < len(
            lot_ids) else None
        step = ConversionStep(
            id=gen_uuid(), conversion_order_id=order.id,
            input_lot_id=lot_id, sequence=s.sequence,
            operation=s.operation, status="PENDING",
            input_length_mm=s.input_length_mm, input_width_mm=s.input_width_mm,
            input_thickness_mm=s.input_thickness_mm, input_qty=s.input_qty,
            input_cft=s.input_cft, output_cft=s.output_cft,
            num_cuts=s.num_cuts, kerf_loss_cft=s.kerf_loss_cft,
            size_waste_cft=s.size_waste_cft, kerf_mm=s.kerf_mm,
        )
        db.add(step)
        await db.flush()
        step_ids.append(step.id)

    # Output pieces — project BOM_SIZE output to inventory
    for o in data.output_pieces:
        step_id = step_ids[o.step_index] if o.step_index < len(
            step_ids) else None
        lot_id = lot_ids[o.input_lot_index] if o.input_lot_index < len(
            lot_ids) else None
        op = ConversionOutputPiece(
            id=gen_uuid(), conversion_order_id=order.id,
            step_id=step_id, input_lot_id=lot_id,
            length_mm=o.length_mm, width_mm=o.width_mm, thickness_mm=o.thickness_mm,
            qty=o.qty, classification=o.classification, tag=o.tag,
            bom_piece_key=o.bom_piece_key, heat_treated=o.heat_treated,
            volume_cft=o.volume_cft,
        )
        db.add(op)
        await db.flush()
        # Project BOM_SIZE output to inventory
        if o.classification == "BOM_SIZE" and o.volume_cft > 0:
            mat_result = await db.execute(
                select(Material).where(
                    Material.length_mm == o.length_mm,
                    Material.width_mm == o.width_mm,
                    Material.thickness_mm == o.thickness_mm,
                    Material.is_active == True,
                ).limit(1)
            )
            mat = mat_result.scalar_one_or_none()
            if mat:
                inv_result = await db.execute(
                    select(Inventory).where(
                        Inventory.material_id == mat.id).limit(1)
                )
                inv = inv_result.scalar_one_or_none()
                if inv:
                    inv.quantity_projected += o.volume_cft
                    op.inventory_id = inv.id

    # Dependencies
    for so_id in data.dependent_order_ids:
        db.add(ConversionOrderDependency(
            id=gen_uuid(), conversion_order_id=order.id,
            sales_order_id=so_id,
        ))

    await db.commit()
    await broadcast("plan_refresh", {"reason": "conversion_order_created", "order_id": order.id})
    return {"id": order.id, "order_number": order_number, "status": "OPEN"}


# ── Approve ────────────────────────────────────────────────────────────────

@router.post("/{id}/approve")
async def approve_conversion_order(
    id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Legacy endpoint — orders are now created directly in OPEN status.
    Returns current status for backward compatibility."""
    order = await db.get(ConversionOrder, id)
    if not order:
        raise HTTPException(404, "Not found")
    return {"id": id, "status": order.status}


# ── Complete a step ────────────────────────────────────────────────────────

@router.post("/{id}/steps/{step_id}/complete")
async def complete_conversion_step(
    id: str,
    step_id: str,
    data: StepCompleteIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Mark a conversion step as complete.
    Moves BOM_SIZE output from quantity_projected → quantity_available.
    User can report production loss (actual_loss_cft) and reduce output qty.
    """
    order = await db.get(ConversionOrder, id)
    if not order or order.status not in ("OPEN", "IN_PROGRESS"):
        raise HTTPException(400, "Order must be OPEN or IN_PROGRESS")

    step = await db.get(ConversionStep, step_id)
    if not step or step.conversion_order_id != id:
        raise HTTPException(404, "Step not found")
    if step.status == "COMPLETED":
        raise HTTPException(400, "Step already completed")

    step.status = "COMPLETED"
    step.completed_at = datetime.datetime.utcnow()
    step.completed_by = user.get("email")
    step.actual_loss_cft = data.actual_loss_cft
    step.actual_input_cft = data.actual_input_cft
    step.actual_output_cft = data.actual_output_cft
    step.notes = data.notes

    # Apply output adjustments (user reducing qty, reclassifying pieces)
    for adj in data.output_adjustments:
        op = await db.get(ConversionOutputPiece, adj.get("output_piece_id"))
        if op and op.conversion_order_id == id:
            if "actual_qty" in adj:
                op.actual_qty = adj["actual_qty"]
            if "reclassify_to" in adj:
                op.classification = adj["reclassify_to"]
                op.tag = adj.get("tag", adj["reclassify_to"])
            # Allow dimension override (user cut to different valid BOM size)
            if "new_length_mm" in adj:
                op.length_mm = adj["new_length_mm"]
            if "new_width_mm" in adj:
                op.width_mm = adj["new_width_mm"]
            if "new_thickness_mm" in adj:
                op.thickness_mm = adj["new_thickness_mm"]
            if "new_bom_piece_key" in adj:
                op.bom_piece_key = adj["new_bom_piece_key"]
            # Recalculate volume if dimensions changed
            actual = op.actual_qty if op.actual_qty is not None else op.qty
            op.volume_cft = round(
                actual * op.length_mm * op.width_mm * op.thickness_mm / 28_316_846.6, 4
            )

    # Add additional scrap pieces (breakage/knots)
    for scrap in data.additional_scrap:
        scrap_vol = round(
            scrap.get("qty", 1) * scrap.get("length_mm", 0) *
            scrap.get("width_mm", 0) *
            scrap.get("thickness_mm", 0) / 28_316_846.6, 4
        )
        db.add(ConversionOutputPiece(
            id=gen_uuid(), conversion_order_id=id,
            step_id=step_id, input_lot_id=step.input_lot_id,
            length_mm=scrap.get("length_mm", 0),
            width_mm=scrap.get("width_mm", 0),
            thickness_mm=scrap.get("thickness_mm", 0),
            qty=scrap.get("qty", 1),
            actual_qty=scrap.get("qty", 1),
            classification="SCRAP",
            tag=scrap.get("reason", "SCRAP"),
            volume_cft=scrap_vol,
        ))

    # Move BOM_SIZE outputs from this step: projected → available
    step_outputs = (await db.execute(
        select(ConversionOutputPiece).where(
            ConversionOutputPiece.step_id == step_id,
            ConversionOutputPiece.classification == "BOM_SIZE",
        )
    )).scalars().all()

    for op in step_outputs:
        actual = op.actual_qty if op.actual_qty is not None else op.qty
        if actual <= 0:
            continue
        actual_vol = actual * (op.length_mm * op.width_mm *
                               op.thickness_mm) / 28_316_846.6
        if op.inventory_id:
            inv = await db.get(Inventory, op.inventory_id)
            if inv:
                inv.quantity_projected = max(
                    0, inv.quantity_projected - op.volume_cft)
                inv.quantity_available += actual_vol
                op.added_to_inventory = True

    # Update order status
    if order.status == "OPEN":
        order.status = "IN_PROGRESS"

    # Check if all steps are complete
    all_steps = (await db.execute(
        select(ConversionStep).where(ConversionStep.conversion_order_id == id)
    )).scalars().all()
    if all(s.status == "COMPLETED" for s in all_steps):
        order.status = "COMPLETED"
        order.completed_at = datetime.datetime.utcnow()

        # Deduct input inventory (was reserved, now consumed)
        inputs = (await db.execute(
            select(ConversionInputLot).where(
                ConversionInputLot.conversion_order_id == id)
        )).scalars().all()
        for il in inputs:
            if il.inventory_id and il.blocked:
                inv = await db.get(Inventory, il.inventory_id)
                if inv:
                    inv.quantity_reserved = max(
                        0, inv.quantity_reserved - il.qty_cft)
                    inv.quantity_available = max(
                        0, inv.quantity_available - il.qty_cft)

        # Mark dependencies as fulfilled
        deps = (await db.execute(
            select(ConversionOrderDependency).where(
                ConversionOrderDependency.conversion_order_id == id)
        )).scalars().all()
        for d in deps:
            d.fulfilled = True

    await db.commit()
    await broadcast("plan_refresh", {"reason": "conversion_step_completed", "order_id": id})
    return {"step_id": step_id, "status": step.status, "order_status": order.status}


# ── Complete entire order at once ──────────────────────────────────────────

@router.post("/{id}/complete")
async def complete_conversion_order(
    id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Mark all pending steps as complete and finalise the order."""
    order = await db.get(ConversionOrder, id)
    if not order or order.status not in ("OPEN", "IN_PROGRESS"):
        raise HTTPException(400, "Order must be OPEN or IN_PROGRESS")

    steps = (await db.execute(
        select(ConversionStep).where(ConversionStep.conversion_order_id == id)
    )).scalars().all()

    now = datetime.datetime.utcnow()
    for step in steps:
        if step.status != "COMPLETED":
            step.status = "COMPLETED"
            step.completed_at = now
            step.completed_by = user.get("email")

    # Move all BOM outputs to available
    outputs = (await db.execute(
        select(ConversionOutputPiece).where(
            ConversionOutputPiece.conversion_order_id == id,
            ConversionOutputPiece.classification == "BOM_SIZE",
            ConversionOutputPiece.added_to_inventory == False,
        )
    )).scalars().all()

    for op in outputs:
        actual = op.actual_qty if op.actual_qty is not None else op.qty
        if actual <= 0:
            continue
        actual_vol = actual * (op.length_mm * op.width_mm *
                               op.thickness_mm) / 28_316_846.6
        if op.inventory_id:
            inv = await db.get(Inventory, op.inventory_id)
            if inv:
                inv.quantity_projected = max(
                    0, inv.quantity_projected - op.volume_cft)
                inv.quantity_available += actual_vol
                op.added_to_inventory = True

    # Deduct input
    inputs = (await db.execute(
        select(ConversionInputLot).where(
            ConversionInputLot.conversion_order_id == id)
    )).scalars().all()
    for il in inputs:
        if il.inventory_id and il.blocked:
            inv = await db.get(Inventory, il.inventory_id)
            if inv:
                inv.quantity_reserved = max(
                    0, inv.quantity_reserved - il.qty_cft)
                inv.quantity_available = max(
                    0, inv.quantity_available - il.qty_cft)

    # Fulfil dependencies
    deps = (await db.execute(
        select(ConversionOrderDependency).where(
            ConversionOrderDependency.conversion_order_id == id)
    )).scalars().all()
    for d in deps:
        d.fulfilled = True

    order.status = "COMPLETED"
    order.completed_at = now
    await db.commit()
    await broadcast("plan_refresh", {"reason": "conversion_order_completed", "order_id": id})
    return {"id": id, "status": "COMPLETED"}


# ── Cancel ─────────────────────────────────────────────────────────────────

@router.post("/{id}/cancel")
async def cancel_conversion_order(
    id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Cancel a conversion order. Unblocks input inventory, removes projected output."""
    order = await db.get(ConversionOrder, id)
    if not order:
        raise HTTPException(404, "Not found")
    if order.status == "COMPLETED":
        raise HTTPException(400, "Cannot cancel a completed order")

    # Unblock inputs
    inputs = (await db.execute(
        select(ConversionInputLot).where(
            ConversionInputLot.conversion_order_id == id)
    )).scalars().all()
    for il in inputs:
        if il.inventory_id and il.blocked:
            inv = await db.get(Inventory, il.inventory_id)
            if inv:
                inv.quantity_reserved = max(
                    0, inv.quantity_reserved - il.qty_cft)
            il.blocked = False

    # Remove projected output
    outputs = (await db.execute(
        select(ConversionOutputPiece).where(
            ConversionOutputPiece.conversion_order_id == id,
            ConversionOutputPiece.classification == "BOM_SIZE",
            ConversionOutputPiece.added_to_inventory == False,
        )
    )).scalars().all()
    for op in outputs:
        if op.inventory_id:
            inv = await db.get(Inventory, op.inventory_id)
            if inv:
                inv.quantity_projected = max(
                    0, inv.quantity_projected - op.volume_cft)

    order.status = "CANCELLED"
    await db.commit()
    await broadcast("plan_refresh", {"reason": "conversion_order_cancelled", "order_id": id})
    return {"id": id, "status": "CANCELLED"}
