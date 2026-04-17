"""
Inventory API: stock levels, seasoning batches.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from pydantic import BaseModel
from typing import Optional
import datetime
from app.core.database import get_db
from app.core.auth import get_current_user
from app.core.events import broadcast
from app.models.inventory import Inventory, SeasoningBatch
from app.models.master import Material
from app.models.base_model import gen_uuid

router = APIRouter(prefix="/inventory", tags=["inventory"])


@router.get("/")
async def list_inventory(db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    """
    List all inventory with auto-classification against active BOMs.
    Inventory whose dimensions match any standard or delivery BOM target
    (within tolerance) is classified as BOM_SIZE. Everything else is Raw (MATERIAL).
    """
    from app.models.master import BOM, BOMItem
    from app.services.holistic_cutting_planner import _dim_in_range, _species_match

    # ── Load all BOM targets (standard + delivery BOMs) ────────────────────
    bom_rows = (await db.execute(
        select(BOMItem, Material)
        .join(Material, BOMItem.material_id == Material.id)
        .join(BOM, BOMItem.bom_id == BOM.id)
        .where(BOM.is_active == True,
               Material.material_type.in_(("TIMBER", "PLYWOOD")))
    )).all()

    bom_targets: list[dict] = []
    seen_keys: set[str] = set()
    for item, mat in bom_rows:
        l = item.req_length_mm or mat.length_mm
        w = item.req_width_mm or mat.width_mm
        t = item.req_thickness_mm or mat.thickness_mm
        if not (l and w and t):
            continue
        species = mat.species or (mat.name.split("-")[0] if mat.name else "")
        ht = bool(mat.heat_treated)
        tol = float(item.tolerance_pct or 2.0)
        key = f"{species}_{int(l)}x{int(w)}x{int(t)}{'_HT' if ht else ''}"
        if key not in seen_keys:
            seen_keys.add(key)
            bom_targets.append({
                "piece_key": key, "species": species,
                "length_mm": float(l), "width_mm": float(w), "thickness_mm": float(t),
                "heat_treatment_required": ht, "tolerance_pct": tol,
            })

    # ── Compute projected qty from OPEN/IN_PROGRESS conversion orders ─────
    from app.models.conversion_order import ConversionOrder, ConversionOutputPiece
    proj_result = await db.execute(
        select(ConversionOutputPiece)
        .join(ConversionOrder, ConversionOutputPiece.conversion_order_id == ConversionOrder.id)
        .where(
            ConversionOrder.status.in_(("OPEN", "IN_PROGRESS")),
            ConversionOutputPiece.classification.notin_(("RAW", "SCRAP")),
            ConversionOutputPiece.added_to_inventory == False,
        )
    )
    # Aggregate projected volume by every possible matching key
    projected_by_inv: dict[str, float] = {}       # inventory_id -> cft
    projected_by_bom_key: dict[str, float] = {}   # bom_piece_key -> cft
    projected_by_dims: dict[str, float] = {}       # "LxWxT" -> cft
    projected_pieces_by_dims: dict[str, int] = {}  # "LxWxT" -> qty
    for op in proj_result.scalars().all():
        actual = op.actual_qty if op.actual_qty is not None else op.qty
        if actual <= 0:
            continue
        vol = op.volume_cft if op.volume_cft and op.volume_cft > 0 else round(
            actual * op.length_mm * op.width_mm * op.thickness_mm / 28_316_846.6, 4
        )
        if vol <= 0:
            continue
        if op.inventory_id:
            projected_by_inv[op.inventory_id] = projected_by_inv.get(
                op.inventory_id, 0) + vol
        if op.bom_piece_key:
            projected_by_bom_key[op.bom_piece_key] = projected_by_bom_key.get(
                op.bom_piece_key, 0) + vol
        dim_key = f"{int(op.length_mm)}x{int(op.width_mm)}x{int(op.thickness_mm)}"
        projected_by_dims[dim_key] = projected_by_dims.get(dim_key, 0) + vol
        projected_pieces_by_dims[dim_key] = projected_pieces_by_dims.get(
            dim_key, 0) + actual

    # ── Load inventory and classify ────────────────────────────────────────
    result = await db.execute(
        select(Inventory, Material).join(
            Material, Inventory.material_id == Material.id)
    )
    rows = []
    dirty = False
    claimed_dims: set[str] = set()  # track which dim keys have been matched
    for inv, mat in result.all():
        mat_species = mat.species or (
            mat.name.split("-")[0] if mat.name else "")
        matched_key = None

        # Only classify TIMBER/PLYWOOD
        if mat.material_type in ("TIMBER", "PLYWOOD", "LOG"):
            for bt in bom_targets:
                if not _species_match(mat_species, bt["species"]):
                    continue
                if bt["heat_treatment_required"] and not mat.heat_treated:
                    continue
                if (
                    _dim_in_range(float(mat.length_mm or 0), bt["length_mm"], bt["tolerance_pct"]) and
                    _dim_in_range(float(mat.width_mm or 0), bt["width_mm"], bt["tolerance_pct"]) and
                    _dim_in_range(float(mat.thickness_mm or 0),
                                  bt["thickness_mm"], bt["tolerance_pct"])
                ):
                    matched_key = bt["piece_key"]
                    break

            new_cls = "BOM_SIZE" if matched_key else "MATERIAL"
            if inv.bom_classification != new_cls:
                inv.bom_classification = new_cls
                dirty = True

        # Compute projected qty from conversion orders
        # Match by: 1) inventory_id, 2) bom_piece_key, 3) exact dimensions, 4) fuzzy dimensions
        conv_projected = projected_by_inv.get(inv.id, 0.0)
        if conv_projected == 0 and matched_key:
            conv_projected = projected_by_bom_key.get(matched_key, 0.0)
        if conv_projected == 0 and mat.length_mm and mat.width_mm and mat.thickness_mm:
            dim_key = f"{int(mat.length_mm)}x{int(mat.width_mm)}x{int(mat.thickness_mm)}"
            conv_projected = projected_by_dims.get(dim_key, 0.0)
            if conv_projected > 0:
                claimed_dims.add(dim_key)
        # Fuzzy dimension match as last resort (5% tolerance)
        if conv_projected == 0 and mat.length_mm and mat.width_mm and mat.thickness_mm:
            for dk, dv in projected_by_dims.items():
                if dk in claimed_dims:
                    continue
                parts = dk.split("x")
                if len(parts) == 3:
                    dl, dw, dt = float(parts[0]), float(
                        parts[1]), float(parts[2])
                    if (_dim_in_range(dl, float(mat.length_mm), 5.0) and
                        _dim_in_range(dw, float(mat.width_mm), 5.0) and
                            _dim_in_range(dt, float(mat.thickness_mm), 5.0)):
                        conv_projected += dv
                        claimed_dims.add(dk)
        # Use the larger of stored projected and computed projected
        effective_projected = max(inv.quantity_projected, conv_projected)

        rows.append({
            "id": inv.id,
            "material_id": inv.material_id,
            "material_name": mat.name,
            "species": mat.species,
            "material_type": mat.material_type,
            "length_mm": mat.length_mm,
            "width_mm": mat.width_mm,
            "thickness_mm": mat.thickness_mm,
            "unit": inv.unit,
            "quantity_available": inv.quantity_available,
            "quantity_reserved": inv.quantity_reserved,
            "quantity_in_seasoning": inv.quantity_in_seasoning,
            "quantity_free": inv.quantity_available - inv.quantity_reserved,
            "quantity_projected": effective_projected,
            "bom_classification": inv.bom_classification,
            "bom_piece_key": matched_key,
            "location": inv.location,
        })

    if dirty:
        await db.commit()

    # ── Add synthetic rows for projected output with no matching inventory ──
    for dim_key, vol in projected_by_dims.items():
        if dim_key in claimed_dims or vol <= 0:
            continue
        parts = dim_key.split("x")
        if len(parts) != 3:
            continue
        dl, dw, dt = float(parts[0]), float(parts[1]), float(parts[2])
        pcs = projected_pieces_by_dims.get(dim_key, 0)
        # Find matching bom_piece_key
        pk = None
        for bt in bom_targets:
            if (_dim_in_range(dl, bt["length_mm"], 5.0) and
                _dim_in_range(dw, bt["width_mm"], 5.0) and
                    _dim_in_range(dt, bt["thickness_mm"], 5.0)):
                pk = bt["piece_key"]
                break
        rows.append({
            "id": f"projected-{dim_key}",
            "material_id": None,
            "material_name": f"Projected: {dim_key.replace('x', '×')}mm",
            "species": None,
            "material_type": "TIMBER",
            "length_mm": dl,
            "width_mm": dw,
            "thickness_mm": dt,
            "unit": "CFT",
            "quantity_available": 0,
            "quantity_reserved": 0,
            "quantity_in_seasoning": 0,
            "quantity_free": 0,
            "quantity_projected": round(vol, 4),
            "bom_classification": "BOM_SIZE",
            "bom_piece_key": pk,
            "location": None,
        })

    return rows


class InventoryAdjustIn(BaseModel):
    # Option A: resolve by dimensional spec
    wood_code: Optional[str] = None
    length_mm: Optional[float] = None
    width_mm: Optional[float] = None
    thickness_mm: Optional[float] = None
    ht_nt: Optional[str] = None  # 'HT' or 'NT'
    # Option B: direct material_id (legacy)
    material_id: Optional[str] = None
    quantity_to_add: float
    unit: Optional[str] = None
    location: Optional[str] = None
    notes: Optional[str] = None


@router.post("/adjust")
async def adjust_inventory(
    data: InventoryAdjustIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Add stock. Resolves material by wood_code+dimensions+ht_nt, or falls back to material_id."""
    mat = None

    if data.wood_code and data.length_mm and data.width_mm and data.thickness_mm and data.ht_nt:
        # Build canonical material name and look it up (or auto-create)
        mat_name = (
            f"{data.wood_code}-"
            f"{round(data.length_mm):04d}-"
            f"{round(data.width_mm):03d}-"
            f"{round(data.thickness_mm):03d}-"
            f"{data.ht_nt}"
        )
        result = await db.execute(
            select(Material).where(Material.name ==
                                   mat_name, Material.is_active == True)
        )
        mat = result.scalar_one_or_none()
        if not mat:
            # Auto-create the material record
            mat = Material(
                id=gen_uuid(),
                name=mat_name,
                species=data.wood_code,
                material_type="TIMBER",
                unit=data.unit or "CFT",
                length_mm=data.length_mm,
                width_mm=data.width_mm,
                thickness_mm=data.thickness_mm,
                heat_treated=(data.ht_nt == "HT"),
                is_active=True,
            )
            db.add(mat)
            await db.flush()
    elif data.material_id:
        mat = await db.get(Material, data.material_id)
        if not mat:
            raise HTTPException(404, "Material not found")
    else:
        raise HTTPException(
            422, "Provide either (wood_code + dimensions + ht_nt) or material_id")

    existing = (await db.execute(
        select(Inventory).where(Inventory.material_id == mat.id)
    )).scalar_one_or_none()

    if existing:
        existing.quantity_available += data.quantity_to_add
        if data.location:
            existing.location = data.location
        inv_id = existing.id
    else:
        unit = data.unit or mat.unit
        obj = Inventory(
            id=gen_uuid(),
            material_id=mat.id,
            quantity_available=data.quantity_to_add,
            quantity_reserved=0.0,
            quantity_in_seasoning=0.0,
            unit=unit,
            location=data.location,
        )
        db.add(obj)
        inv_id = obj.id

    await db.commit()
    await broadcast("plan_refresh", {"reason": "inventory_imported", "material_id": mat.id, "added": data.quantity_to_add})
    return {"success": True, "material": mat.name, "added": data.quantity_to_add, "inventory_id": inv_id}


class SeasoningBatchIn(BaseModel):
    batch_name: str
    material_id: str
    quantity: float
    unit: str
    start_date: str
    seasoning_days: int
    linked_order_id: Optional[str] = None
    notes: Optional[str] = None


@router.get("/seasoning")
async def list_seasoning_batches(db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    result = await db.execute(select(SeasoningBatch).where(SeasoningBatch.status == "IN_PROGRESS"))
    return result.scalars().all()


@router.post("/seasoning")
async def create_seasoning_batch(
    data: SeasoningBatchIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    start = datetime.date.fromisoformat(data.start_date)
    end = start + datetime.timedelta(days=data.seasoning_days)
    obj = SeasoningBatch(
        id=gen_uuid(),
        batch_name=data.batch_name,
        material_id=data.material_id,
        quantity=data.quantity,
        unit=data.unit,
        start_date=start,
        expected_end_date=end,
        linked_order_id=data.linked_order_id,
        notes=data.notes,
    )
    db.add(obj)
    await db.commit()
    await db.refresh(obj)
    await broadcast("plan_refresh", {"reason": "seasoning_batch_added", "batch_id": obj.id})
    return obj


@router.patch("/seasoning/{batch_id}/complete")
async def complete_seasoning(batch_id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    batch = await db.get(SeasoningBatch, batch_id)
    if not batch:
        raise HTTPException(404, "Batch not found")
    batch.status = "COMPLETED"
    batch.actual_end_date = datetime.date.today()
    await db.commit()
    await broadcast("plan_refresh", {"reason": "seasoning_completed", "batch_id": batch_id})
    return {"success": True}
