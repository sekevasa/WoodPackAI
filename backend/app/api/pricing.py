"""
Pricing API: Customer-Product Mappings, Pricing Configs, Cost per CFT, Cost Price calculation.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from pydantic import BaseModel
from typing import Optional
from app.core.database import get_db
from app.core.auth import get_current_user
from app.models.pricing import CustomerProductMapping, PricingConfig, Species
from app.models.master import Customer, Product, BOM, BOMItem, BOMOperation, Material
from app.models.base_model import gen_uuid
from app.services.pricing_engine import compute as engine_compute, MissingCostConfigError

router = APIRouter(prefix="/pricing", tags=["pricing"])


# ── Customer-Product Mappings ──────────────────────────────────────────────

class MappingIn(BaseModel):
    customer_id: str
    product_id: str


@router.get("/mappings")
async def list_mappings(
    customer_id: Optional[str] = None,
    product_id: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    q = select(CustomerProductMapping)
    if customer_id:
        q = q.where(CustomerProductMapping.customer_id == customer_id)
    if product_id:
        q = q.where(CustomerProductMapping.product_id == product_id)
    q = q.order_by(CustomerProductMapping.is_active.desc())
    result = await db.execute(q)
    mappings = result.scalars().all()
    out = []
    for m in mappings:
        cust = await db.get(Customer, m.customer_id)
        prod = await db.get(Product, m.product_id)
        out.append({
            "id": m.id,
            "customer_id": m.customer_id,
            "customer_name": cust.name if cust else "",
            "product_id": m.product_id,
            "product_name": prod.name if prod else "",
            "is_active": m.is_active,
        })
    return out


@router.post("/mappings")
async def create_mapping(data: MappingIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    # Uniqueness check
    dup = await db.execute(
        select(CustomerProductMapping).where(
            CustomerProductMapping.customer_id == data.customer_id,
            CustomerProductMapping.product_id == data.product_id,
            CustomerProductMapping.is_active == True,
        )
    )
    if dup.scalar_one_or_none():
        raise HTTPException(
            422, "An active mapping for this customer-product pair already exists")
    obj = CustomerProductMapping(id=gen_uuid(), **data.model_dump())
    db.add(obj)
    await db.flush()

    # Auto-copy standard BOM to delivery BOM
    bom_result = await db.execute(
        select(BOM).where(BOM.product_id == data.product_id,
                          BOM.is_active == True, BOM.is_custom == False)
    )
    src_bom = bom_result.scalar_one_or_none()
    if src_bom:
        new_bom = BOM(
            id=gen_uuid(), product_id=data.product_id,
            version=f"{src_bom.version}-delivery", is_custom=True,
            notes=f"Delivery BOM for customer mapping {obj.id}", is_active=True,
        )
        db.add(new_bom)
        await db.flush()
        items_result = await db.execute(select(BOMItem).where(BOMItem.bom_id == src_bom.id))
        for it in items_result.scalars().all():
            db.add(BOMItem(
                id=gen_uuid(), bom_id=new_bom.id,
                material_id=it.material_id, quantity=it.quantity, unit=it.unit,
                req_length_mm=it.req_length_mm, req_width_mm=it.req_width_mm,
                req_thickness_mm=it.req_thickness_mm, tolerance_pct=it.tolerance_pct,
            ))
        obj.delivery_bom_id = new_bom.id

    await db.commit()
    await db.refresh(obj)
    return obj


@router.patch("/mappings/{id}/toggle-active")
async def toggle_mapping_active(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(CustomerProductMapping, id)
    if not obj:
        raise HTTPException(404, "Mapping not found")
    obj.is_active = not obj.is_active
    await db.commit()
    return {"id": obj.id, "is_active": obj.is_active}


@router.delete("/mappings/{id}")
async def deactivate_mapping(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(CustomerProductMapping, id)
    if not obj:
        raise HTTPException(404, "Mapping not found")
    obj.is_active = False
    await db.commit()
    return {"success": True}


# ── Pricing Config ─────────────────────────────────────────────────────────

class PricingConfigIn(BaseModel):
    delivery_charge: float = 0.0
    handling_charge: float = 0.0
    overhead_rs: float = 0.0
    profit_pct: float = 0.0


@router.get("/mappings/{id}/config")
async def get_config(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    mapping = await db.get(CustomerProductMapping, id)
    if not mapping:
        raise HTTPException(404, "Mapping not found")
    cfg_result = await db.execute(select(PricingConfig).where(PricingConfig.mapping_id == id))
    cfg = cfg_result.scalar_one_or_none()
    if not cfg:
        return {"config": None}
    return {"config": {
        "delivery_charge": cfg.delivery_charge,
        "handling_charge": cfg.handling_charge,
        "overhead_rs": cfg.overhead_rs,
        "profit_pct": cfg.profit_pct,
    }}


@router.put("/mappings/{id}/config")
async def save_config(id: str, data: PricingConfigIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    mapping = await db.get(CustomerProductMapping, id)
    if not mapping:
        raise HTTPException(404, "Mapping not found")

    cfg_result = await db.execute(select(PricingConfig).where(PricingConfig.mapping_id == id))
    cfg = cfg_result.scalar_one_or_none()
    if cfg:
        cfg.delivery_charge = data.delivery_charge
        cfg.handling_charge = data.handling_charge
        cfg.overhead_rs = data.overhead_rs
        cfg.profit_pct = data.profit_pct
    else:
        cfg = PricingConfig(
            id=gen_uuid(), mapping_id=id,
            delivery_charge=data.delivery_charge,
            handling_charge=data.handling_charge,
            overhead_rs=data.overhead_rs,
            profit_pct=data.profit_pct,
        )
        db.add(cfg)

    await db.commit()
    return {"success": True}


async def _bom_items_for_compute(bom_id: str, db: AsyncSession) -> list[dict]:
    """Load BOM items enriched with wood_code/ht_nt for the pricing engine.
    wood_code is resolved from the linked Material's species field by matching
    against the Species master (common_name or scientific_name, case-insensitive).
    """
    # Pre-load all active species for name→wood_code resolution
    species_result = await db.execute(select(Species).where(Species.is_active == True))
    all_species = species_result.scalars().all()

    def resolve_wood_code(species_str: str) -> str:
        if not species_str:
            return ""
        s = species_str.strip().lower()
        for sp in all_species:
            if sp.wood_code.lower() == s:
                return sp.wood_code
            if sp.common_name and sp.common_name.strip().lower() == s:
                return sp.wood_code
            if sp.scientific_name and sp.scientific_name.strip().lower() == s:
                return sp.wood_code
        # Partial / prefix match as fallback
        for sp in all_species:
            if sp.common_name and s.startswith(sp.common_name.strip().lower()):
                return sp.wood_code
            if sp.scientific_name and s.startswith(sp.scientific_name.strip().lower()):
                return sp.wood_code
            if s.startswith(sp.wood_code.lower()):
                return sp.wood_code
        return species_str.strip().upper()  # return raw; engine will flag if missing

    items_result = await db.execute(select(BOMItem).where(BOMItem.bom_id == bom_id))
    out = []
    for it in items_result.scalars().all():
        mat = await db.get(Material, it.material_id)
        wood_code = ""
        ht_nt = "NT"
        if mat:
            # Primary: resolve species name → wood_code from Species master
            wood_code = resolve_wood_code(mat.species or "")
            ht_nt = "HT" if mat.heat_treated else "NT"
            # Fallback: parse from material name code (e.g. EU-1200-075-050-HT)
            if not wood_code and mat.name:
                parts = mat.name.split("-")
                if len(parts) >= 2:
                    wood_code = resolve_wood_code(
                        parts[0]) or parts[0].strip().upper()
                if parts[-1].strip().upper() in ("HT", "NT"):
                    ht_nt = parts[-1].strip().upper()
        out.append({
            "material_id": it.material_id,
            "material_name": mat.name if mat else "",
            "quantity": it.quantity,
            "unit": it.unit,
            "req_length_mm": it.req_length_mm,
            "req_width_mm": it.req_width_mm,
            "req_thickness_mm": it.req_thickness_mm,
            "wood_code": wood_code,
            "ht_nt": ht_nt,
            "material_type": mat.material_type if mat else "",
            "cost_per_unit": mat.cost_per_unit if mat else 0.0,
        })
    return out


@router.get("/mappings/{id}/master-bom")
async def get_master_bom(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    """Return the product's standard (master) BOM items for this mapping — read-only."""
    mapping = await db.get(CustomerProductMapping, id)
    if not mapping:
        raise HTTPException(404, "Mapping not found")
    bom_result = await db.execute(
        select(BOM).where(BOM.product_id == mapping.product_id,
                          BOM.is_active == True, BOM.is_custom == False)
    )
    bom = bom_result.scalars().first()
    if not bom:
        return {"bom": None, "items": []}
    items_result = await db.execute(select(BOMItem).where(BOMItem.bom_id == bom.id))
    enriched = []
    for it in items_result.scalars().all():
        mat = await db.get(Material, it.material_id)
        enriched.append({
            "id": it.id, "material_id": it.material_id,
            "material_name": mat.name if mat else "",
            "material_type": mat.material_type if mat else "",
            "heat_treated": mat.heat_treated if mat else False,
            "heat_treated": mat.heat_treated if mat else False,
            "quantity": it.quantity, "unit": it.unit,
            "req_length_mm": it.req_length_mm, "req_width_mm": it.req_width_mm,
            "req_thickness_mm": it.req_thickness_mm, "tolerance_pct": it.tolerance_pct,
        })
    return {"bom": {"id": bom.id, "version": bom.version, "notes": bom.notes}, "items": enriched}


@router.post("/mappings/{id}/calculate")
async def calculate_cost_price(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    """Calculate price for both master BOM and delivery BOM using species costs."""
    mapping = await db.get(CustomerProductMapping, id)
    if not mapping:
        raise HTTPException(404, "Mapping not found")

    cfg_result = await db.execute(select(PricingConfig).where(PricingConfig.mapping_id == id))
    cfg = cfg_result.scalar_one_or_none()
    if not cfg:
        raise HTTPException(422, "No pricing config found for this mapping")

    pricing_config_dict = {
        "delivery_charge": cfg.delivery_charge,
        "handling_charge": cfg.handling_charge,
        "overhead_rs": cfg.overhead_rs,
        "profit_pct": cfg.profit_pct,
    }

    # Load all active species costs
    species_result = await db.execute(select(Species).where(Species.is_active == True))
    species_costs = [
        {"wood_code": s.wood_code, "cost_per_unit_nt": s.cost_per_unit_nt,
            "cost_per_unit_ht": s.cost_per_unit_ht}
        for s in species_result.scalars().all()
    ]

    # Master BOM
    master_bom_result = await db.execute(
        select(BOM).where(BOM.product_id == mapping.product_id,
                          BOM.is_active == True, BOM.is_custom == False)
    )
    master_bom = master_bom_result.scalars().first()
    if not master_bom:
        raise HTTPException(422, "No active master BOM found for this product")

    master_items = await _bom_items_for_compute(master_bom.id, db)
    try:
        master_result = engine_compute(
            master_items, pricing_config_dict, species_costs)
    except MissingCostConfigError as e:
        missing_names = list({p[0] for p in e.missing_pairs})
        raise HTTPException(
            422, f"No cost configured for species: {missing_names}. "
            f"Add these wood codes with NT/HT costs in Master Data → Species tab.")

    # Delivery BOM (optional)
    delivery_result = None
    if mapping.delivery_bom_id:
        delivery_items = await _bom_items_for_compute(mapping.delivery_bom_id, db)
        try:
            delivery_result = engine_compute(
                delivery_items, pricing_config_dict, species_costs)
        except MissingCostConfigError:
            delivery_result = None

    return {
        "master": master_result,
        "delivery": delivery_result,
        "final_price": master_result["final_price"],
        "delivery_final_price": delivery_result["final_price"] if delivery_result else None,
    }


# ── Delivery BOM ───────────────────────────────────────────────────────────

class DeliveryBOMItemIn(BaseModel):
    material_id: str
    quantity: int
    unit: str
    req_length_mm: Optional[float] = None
    req_width_mm: Optional[float] = None
    req_thickness_mm: Optional[float] = None
    tolerance_pct: float = 2.0
    notes: Optional[str] = None


class DeliveryBOMIn(BaseModel):
    version: str = "1.0"
    notes: Optional[str] = None
    items: list[DeliveryBOMItemIn] = []


@router.get("/mappings/{id}/delivery-bom")
async def get_delivery_bom(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    """Return the delivery BOM for this customer-product mapping, or null if none."""
    mapping = await db.get(CustomerProductMapping, id)
    if not mapping:
        raise HTTPException(404, "Mapping not found")
    if not mapping.delivery_bom_id:
        return {"bom": None, "items": []}
    bom = await db.get(BOM, mapping.delivery_bom_id)
    if not bom:
        return {"bom": None, "items": []}
    items_result = await db.execute(select(BOMItem).where(BOMItem.bom_id == bom.id))
    enriched = []
    for it in items_result.scalars().all():
        mat = await db.get(Material, it.material_id)
        enriched.append({
            "id": it.id, "material_id": it.material_id,
            "material_name": mat.name if mat else "",
            "material_type": mat.material_type if mat else "",
            "heat_treated": mat.heat_treated if mat else False,
            "quantity": it.quantity, "unit": it.unit,
            "req_length_mm": it.req_length_mm, "req_width_mm": it.req_width_mm,
            "req_thickness_mm": it.req_thickness_mm, "tolerance_pct": it.tolerance_pct,
            "notes": it.notes,
        })
    return {"bom": {"id": bom.id, "version": bom.version, "notes": bom.notes}, "items": enriched}


@router.post("/mappings/{id}/delivery-bom/copy")
async def copy_bom_to_delivery(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    """Copy the product's standard BOM into a new customer-scoped Delivery BOM."""
    mapping = await db.get(CustomerProductMapping, id)
    if not mapping:
        raise HTTPException(404, "Mapping not found")

    # Load standard BOM (non-custom only)
    bom_result = await db.execute(
        select(BOM).where(BOM.product_id == mapping.product_id,
                          BOM.is_active == True, BOM.is_custom == False)
    )
    src_bom = bom_result.scalar_one_or_none()
    if not src_bom:
        raise HTTPException(
            422, "No active standard BOM found for this product")

    # Deactivate existing delivery BOM if any
    if mapping.delivery_bom_id:
        old = await db.get(BOM, mapping.delivery_bom_id)
        if old:
            old.is_active = False
            await db.flush()

    # Create new delivery BOM (is_custom=True, scoped to customer via mapping)
    new_bom = BOM(
        id=gen_uuid(),
        product_id=mapping.product_id,
        version=f"{src_bom.version}-delivery",
        is_custom=True,
        notes=f"Delivery BOM for customer mapping {id}",
        is_active=True,
    )
    db.add(new_bom)
    await db.flush()

    # Copy items
    items_result = await db.execute(select(BOMItem).where(BOMItem.bom_id == src_bom.id))
    for it in items_result.scalars().all():
        db.add(BOMItem(
            id=gen_uuid(), bom_id=new_bom.id,
            material_id=it.material_id, quantity=it.quantity, unit=it.unit,
            req_length_mm=it.req_length_mm, req_width_mm=it.req_width_mm,
            req_thickness_mm=it.req_thickness_mm, tolerance_pct=it.tolerance_pct,
            notes=it.notes,
        ))

    mapping.delivery_bom_id = new_bom.id
    await db.commit()
    return {"id": new_bom.id, "version": new_bom.version}


@router.put("/mappings/{id}/delivery-bom")
async def update_delivery_bom(id: str, data: DeliveryBOMIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    """Update the delivery BOM items for this mapping."""
    mapping = await db.get(CustomerProductMapping, id)
    if not mapping or not mapping.delivery_bom_id:
        raise HTTPException(
            404, "No delivery BOM found — copy from standard BOM first")
    bom = await db.get(BOM, mapping.delivery_bom_id)
    if not bom:
        raise HTTPException(404, "Delivery BOM not found")

    bom.version = data.version
    bom.notes = data.notes

    # Replace items
    old_items = await db.execute(select(BOMItem).where(BOMItem.bom_id == bom.id))
    for it in old_items.scalars().all():
        await db.delete(it)
    await db.flush()
    for it in data.items:
        db.add(BOMItem(id=gen_uuid(), bom_id=bom.id, **it.model_dump()))

    await db.commit()
    return {"success": True}
