"""
Procurement API
===============
POST /procurement/run          — run procurement agent against current shortfalls
GET  /procurement/shortfalls   — show current material shortfalls from active orders
POST /procurement/po           — create a PO from agent recommendation
GET  /procurement/pos          — list all POs with supplier + items
PATCH /procurement/po/{id}/status — update PO status
"""
from __future__ import annotations

from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import get_current_user
from app.core.database import get_db
from app.core.events import broadcast
from app.models.base_model import gen_uuid
from app.models.master import Material, Supplier, SupplierMaterial
from app.models.inventory import Inventory
from app.models.orders import (
    PurchaseOrder, PurchaseOrderItem,
    SalesOrder,
)
from app.api.pipeline import _bom_items_for_order, _material_demand_for_order
from app.services.notifications import notify_po_sent

router = APIRouter(prefix="/procurement", tags=["procurement"])


# ── Shortfall calculation ──────────────────────────────────────────────────

async def _compute_shortfalls(db: AsyncSession) -> list[dict]:
    """
    For every active (CONFIRMED / IN_PRODUCTION) order, compute total material
    demand, subtract available inventory, return shortfalls.
    """
    active_result = await db.execute(
        select(SalesOrder).where(
            SalesOrder.status.in_(("CONFIRMED", "IN_PRODUCTION"))
        )
    )
    active_orders = active_result.scalars().all()

    # Aggregate demand per material
    demand: dict[str, float] = {}
    for order in active_orders:
        bom_items, _, _ = await _bom_items_for_order(db, order.id)
        mat_demand = _material_demand_for_order(bom_items)
        for mat_name, qty in mat_demand.items():
            demand[mat_name] = demand.get(mat_name, 0.0) + qty

    if not demand:
        return []

    # Get current inventory
    inv_result = await db.execute(
        select(Inventory, Material).join(
            Material, Inventory.material_id == Material.id)
    )
    stock: dict[str, dict] = {}
    for inv, mat in inv_result.all():
        stock[mat.name] = {
            "material_id": mat.id,
            "material_name": mat.name,
            "unit": mat.unit,
            "available": inv.quantity_free,
            "in_seasoning": inv.quantity_in_seasoning,
        }

    shortfalls = []
    for mat_name, needed in demand.items():
        available = stock.get(mat_name, {}).get("available", 0.0)
        if available < needed:
            shortfall = round(needed - available, 4)
            shortfalls.append({
                "material_name": mat_name,
                "material_id": stock.get(mat_name, {}).get("material_id"),
                "unit": stock.get(mat_name, {}).get("unit", "CFT"),
                "demand_cft": round(needed, 4),
                "available_cft": round(available, 4),
                "shortfall_qty": shortfall,
            })

    return shortfalls


# ── Endpoints ──────────────────────────────────────────────────────────────

@router.get("/shortfalls")
async def get_shortfalls(
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    shortfalls = await _compute_shortfalls(db)
    return {"as_of": str(date.today()), "shortfalls": shortfalls, "count": len(shortfalls)}


@router.post("/run")
async def run_procurement(
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Compute shortfalls, match best suppliers, return recommended POs.
    Does NOT create POs — returns recommendations for human approval.
    """
    shortfalls = await _compute_shortfalls(db)
    if not shortfalls:
        return {"message": "No shortfalls found. All active orders are covered.", "recommendations": []}

    # Load suppliers with material mappings
    sup_result = await db.execute(
        select(Supplier, SupplierMaterial, Material)
        .join(SupplierMaterial, Supplier.id == SupplierMaterial.supplier_id)
        .join(Material, SupplierMaterial.material_id == Material.id)
        .where(Supplier.is_active == True)
    )
    rows = sup_result.all()

    # Build supplier → materials map
    supplier_map: dict[str, dict] = {}
    for sup, sm, mat in rows:
        if sup.id not in supplier_map:
            supplier_map[sup.id] = {
                "id": sup.id,
                "name": sup.name,
                "email": sup.email,
                "is_preferred": sup.is_preferred,
                "materials": [],
            }
        supplier_map[sup.id]["materials"].append({
            "material_id": mat.id,
            "material_name": mat.name,
            "unit_price": sm.unit_price,
            "lead_time_days": sm.lead_time_days,
            "min_order_qty": sm.min_order_qty or 0,
            "heat_treatment_available": sm.heat_treatment_available,
        })

    suppliers = list(supplier_map.values())

    # Match each shortfall to best supplier
    recommendations = []
    for sf in shortfalls:
        mat_name = sf["material_name"]
        needed = sf["shortfall_qty"]

        matching = [
            s for s in suppliers
            if any(m["material_name"] == mat_name for m in s["materials"])
        ]

        if not matching:
            recommendations.append({
                **sf,
                "supplier": None,
                "note": f"No supplier found for {mat_name}. Manual sourcing required.",
                "recommended_qty": needed,
                "unit_price": None,
                "total_price": None,
                "lead_time_days": None,
                "expected_delivery": None,
            })
            continue

        def score(s):
            m = next(x for x in s["materials"]
                     if x["material_name"] == mat_name)
            return (
                -int(s["is_preferred"]),
                m["unit_price"],
                m["lead_time_days"],
            )

        best = sorted(matching, key=score)[0]
        mat_info = next(m for m in best["materials"]
                        if m["material_name"] == mat_name)

        # Round up to min order qty
        order_qty = max(needed, mat_info["min_order_qty"])
        total = round(order_qty * mat_info["unit_price"], 2)
        expected_delivery = str(
            date.today() + timedelta(days=mat_info["lead_time_days"]))

        recommendations.append({
            **sf,
            "supplier_id": best["id"],
            "supplier_name": best["name"],
            "supplier_email": best["email"],
            "is_preferred_supplier": best["is_preferred"],
            "recommended_qty": round(order_qty, 4),
            "unit_price": mat_info["unit_price"],
            "total_price": total,
            "lead_time_days": mat_info["lead_time_days"],
            "expected_delivery": expected_delivery,
            "heat_treatment_available": mat_info["heat_treatment_available"],
        })

    return {
        "as_of": str(date.today()),
        "shortfall_count": len(shortfalls),
        "recommendations": recommendations,
    }


class CreatePORequest(BaseModel):
    supplier_id: str
    items: list[dict]   # [{material_id, quantity, unit, unit_price, specs?}]
    expected_delivery_date: Optional[str] = None
    notes: Optional[str] = None
    sales_order_id: Optional[str] = None


@router.post("/po")
async def create_purchase_order(
    data: CreatePORequest,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    supplier = await db.get(Supplier, data.supplier_id)
    if not supplier:
        raise HTTPException(404, "Supplier not found")

    # Generate PO number
    count_result = await db.execute(select(func.count()).select_from(PurchaseOrder))
    count = count_result.scalar() or 0
    po_number = f"PO-{date.today().strftime('%Y%m')}-{count + 1:04d}"

    total = sum(item["quantity"] * item["unit_price"] for item in data.items)

    po = PurchaseOrder(
        id=gen_uuid(),
        po_number=po_number,
        supplier_id=data.supplier_id,
        sales_order_id=data.sales_order_id,
        status="DRAFT",
        total_amount=round(total, 2),
        expected_delivery_date=date.fromisoformat(
            data.expected_delivery_date) if data.expected_delivery_date else None,
        notes=data.notes,
    )
    db.add(po)

    for item in data.items:
        poi = PurchaseOrderItem(
            id=gen_uuid(),
            po_id=po.id,
            material_id=item["material_id"],
            quantity=item["quantity"],
            unit=item.get("unit", "CFT"),
            unit_price=item["unit_price"],
            line_total=round(item["quantity"] * item["unit_price"], 2),
            species=item.get("species"),
            grade=item.get("grade"),
            heat_treatment_required=item.get("heat_treatment_required", False),
            dimensions_spec=item.get("dimensions_spec"),
        )
        db.add(poi)

    await db.commit()
    await db.refresh(po)

    await broadcast("po_created", {
        "po_number": po_number,
        "supplier": supplier.name,
        "total": round(total, 2),
    })

    return {
        "po_id": po.id,
        "po_number": po_number,
        "supplier": supplier.name,
        "total_amount": round(total, 2),
        "status": "DRAFT",
    }


@router.get("/pos")
async def list_pos(
    status: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    query = (
        select(PurchaseOrder, Supplier)
        .join(Supplier, PurchaseOrder.supplier_id == Supplier.id)
        .order_by(PurchaseOrder.created_at.desc())
    )
    if status:
        query = query.where(PurchaseOrder.status == status)
    result = await db.execute(query)
    rows = result.all()

    out = []
    for po, sup in rows:
        items_result = await db.execute(
            select(PurchaseOrderItem, Material)
            .join(Material, PurchaseOrderItem.material_id == Material.id)
            .where(PurchaseOrderItem.po_id == po.id)
        )
        items = [
            {
                "material": mat.name,
                "quantity": poi.quantity,
                "unit": poi.unit,
                "unit_price": poi.unit_price,
                "line_total": poi.line_total,
            }
            for poi, mat in items_result.all()
        ]
        out.append({
            "id": po.id,
            "po_number": po.po_number,
            "supplier": sup.name,
            "supplier_email": sup.email,
            "status": po.status,
            "total_amount": po.total_amount,
            "expected_delivery_date": str(po.expected_delivery_date) if po.expected_delivery_date else None,
            "actual_delivery_date": str(po.actual_delivery_date) if po.actual_delivery_date else None,
            "created_at": str(po.created_at),
            "items": items,
        })
    return out


@router.patch("/po/{po_id}/status")
async def update_po_status(
    po_id: str,
    status: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    po = await db.get(PurchaseOrder, po_id)
    if not po:
        raise HTTPException(404, "PO not found")
    valid = ("DRAFT", "PENDING_APPROVAL", "SENT",
             "ACKNOWLEDGED", "DELIVERED", "CANCELLED")
    if status not in valid:
        raise HTTPException(400, f"status must be one of {valid}")
    po.status = status
    if status == "DELIVERED":
        po.actual_delivery_date = date.today()
        await broadcast("plan_refresh", {"reason": "po_delivered", "po_id": po_id})
    if status == "SENT":
        supplier = await db.get(Supplier, po.supplier_id)
        if supplier:
            items_result = await db.execute(
                select(PurchaseOrderItem, Material)
                .join(Material, PurchaseOrderItem.material_id == Material.id)
                .where(PurchaseOrderItem.po_id == po_id)
            )
            items = [
                {"material": mat.name, "quantity": poi.quantity, "unit": poi.unit,
                 "unit_price": poi.unit_price, "line_total": poi.line_total}
                for poi, mat in items_result.all()
            ]
            await notify_po_sent(db, po, supplier, items)
            await db.commit()
    return {"success": True, "po_id": po_id, "status": status}
