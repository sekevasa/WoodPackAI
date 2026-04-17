"""
Master data CRUD APIs: Customers, Suppliers, Materials, Machines, Workers, Products, BOMs.

Material naming convention: {SPECIES_CODE}-{LENGTH}-{WIDTH}-{THICKNESS}-{HT|NT}
  e.g.  PN-1200-075-050-HT  (Pine, 1200mm long, 75mm wide, 50mm thick, heat treated)
        TK-2400-150-025-NT  (Teak, 2400mm, 150mm, 25mm, not treated)
"""
import re as _re
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from pydantic import BaseModel
from typing import Optional
from app.core.database import get_db
from app.core.auth import get_current_user
from app.models.master import (
    Customer, Supplier, Material, Machine, WorkerRole,
    Product, BOM, BOMItem, BOMOperation,
)
from app.models.pricing import Species
from app.models.base_model import gen_uuid

router = APIRouter(prefix="/masters", tags=["masters"])

# ── Species code map ───────────────────────────────────────────────────────
SPECIES_CODES = {
    "teak": "TK", "tectona grandis": "TK",
    "pine": "PN", "pinus": "PN",
    "sal": "SL", "shorea robusta": "SL",
    "eucalyptus": "EU", "eucalyptus sp.": "EU",
    "mango": "MG", "mangifera indica": "MG",
    "bamboo": "BB",
    "plywood": "PW",
    "mdf": "MD",
    "hardwood": "HW",
    "softwood": "SW",
}


def species_code(species: str) -> str:
    if not species:
        return "XX"
    return SPECIES_CODES.get(species.lower().strip(), species[:2].upper())


def generate_material_code(
    species: str,
    length_mm: Optional[float],
    width_mm: Optional[float],
    thickness_mm: Optional[float],
    heat_treated: bool,
) -> str:
    """Generate PN-1200-075-050-HT style code."""
    sc = species_code(species)
    l = f"{round(length_mm):04d}" if length_mm else "XXXX"
    w = f"{round(width_mm):03d}" if width_mm else "XXX"
    t = f"{round(thickness_mm):03d}" if thickness_mm else "XXX"
    ht = "HT" if heat_treated else "NT"
    return f"{sc}-{l}-{w}-{t}-{ht}"


# ── Customers ──────────────────────────────────────────────────────────────

class CustomerIn(BaseModel):
    name: str
    gst_number: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None
    contact_person: Optional[str] = None


@router.get("/customers")
async def list_customers(db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    result = await db.execute(select(Customer).order_by(Customer.is_active.desc()))
    return result.scalars().all()


@router.post("/customers")
async def create_customer(data: CustomerIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = Customer(id=gen_uuid(), **data.model_dump())
    db.add(obj)
    await db.commit()
    await db.refresh(obj)
    return obj


@router.get("/customers/{id}")
async def get_customer(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Customer, id)
    if not obj:
        raise HTTPException(404, "Customer not found")
    return obj


@router.put("/customers/{id}")
async def update_customer(id: str, data: CustomerIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Customer, id)
    if not obj:
        raise HTTPException(404, "Customer not found")
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(obj, k, v)
    await db.commit()
    await db.refresh(obj)
    return obj


@router.patch("/customers/{id}/toggle-active")
async def toggle_customer_active(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Customer, id)
    if not obj:
        raise HTTPException(404, "Customer not found")
    obj.is_active = not obj.is_active
    await db.commit()
    return {"id": obj.id, "is_active": obj.is_active}


# ── Suppliers ──────────────────────────────────────────────────────────────

class SupplierIn(BaseModel):
    name: str
    gst_number: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None
    contact_person: Optional[str] = None
    is_preferred: bool = False


@router.get("/suppliers")
async def list_suppliers(db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    result = await db.execute(select(Supplier).order_by(Supplier.is_active.desc(), Supplier.name))
    return result.scalars().all()


@router.post("/suppliers")
async def create_supplier(data: SupplierIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = Supplier(id=gen_uuid(), **data.model_dump())
    db.add(obj)
    await db.commit()
    await db.refresh(obj)
    return obj


@router.put("/suppliers/{id}")
async def update_supplier(id: str, data: SupplierIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Supplier, id)
    if not obj:
        raise HTTPException(404, "Supplier not found")
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(obj, k, v)
    await db.commit()
    await db.refresh(obj)
    return obj


@router.patch("/suppliers/{id}/toggle-active")
async def toggle_supplier_active(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Supplier, id)
    if not obj:
        raise HTTPException(404, "Supplier not found")
    obj.is_active = not obj.is_active
    await db.commit()
    return {"id": obj.id, "is_active": obj.is_active}


@router.delete("/suppliers/{id}")
async def delete_supplier(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Supplier, id)
    if not obj:
        raise HTTPException(404, "Supplier not found")
    obj.is_active = False
    await db.commit()
    return {"success": True}


# ── Materials ──────────────────────────────────────────────────────────────

class MaterialIn(BaseModel):
    species: Optional[str] = None
    grade: Optional[str] = None
    unit: str                        # CFT, CBM, SQFT, NOS — enforced per type
    material_type: str               # LOG, TIMBER, PLYWOOD, HARDWARE, CONSUMABLE
    length_mm: Optional[float] = None
    width_mm: Optional[float] = None
    thickness_mm: Optional[float] = None
    circumference_mm: Optional[float] = None  # LOG only
    heat_treated: bool = False
    cost_per_unit: float = 0.0
    # name is auto-generated from the above fields; can be overridden
    name: Optional[str] = None


@router.get("/materials")
async def list_materials(db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    result = await db.execute(select(Material).order_by(Material.is_active.desc(), Material.name))
    return result.scalars().all()


@router.get("/materials/bom-eligible")
async def list_bom_eligible_materials(db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    """Return active materials that can be used in BOMs (excludes LOG type)."""
    result = await db.execute(
        select(Material).where(Material.is_active ==
                               True, Material.material_type != "LOG")
    )
    return result.scalars().all()


@router.post("/materials")
async def create_material(data: MaterialIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    mat_type = data.material_type.upper()
    # Enforce unit per type
    if mat_type in ("LOG", "TIMBER"):
        unit = data.unit.upper() if data.unit.upper() in ("CFT", "CBM") else "CFT"
        cost_per_unit = 0.0  # tracked in Species
    elif mat_type == "PLYWOOD":
        unit = "SQFT"
        if not data.cost_per_unit or data.cost_per_unit <= 0:
            raise HTTPException(
                422, "Cost per unit is required for PLYWOOD materials")
        cost_per_unit = round(data.cost_per_unit, 2)
    else:  # CONSUMABLE
        unit = "NOS"
        if not data.cost_per_unit or data.cost_per_unit <= 0:
            raise HTTPException(
                422, f"Cost per unit is required for {mat_type} materials")
        cost_per_unit = round(data.cost_per_unit, 2)
        if not data.grade or not data.grade.strip():
            raise HTTPException(
                422, "Description is required for consumable materials")

    # For consumable, name = description (grade)
    if mat_type == "CONSUMABLE":
        name = data.name or (data.grade or "").strip()
    elif mat_type == "PLYWOOD":
        t = int(data.thickness_mm) if data.thickness_mm else 0
        name = data.name or f"{t} MM Plywood" if t else data.name or "Plywood"
    else:
        name = data.name or generate_material_code(
            data.species or "", data.length_mm, data.width_mm, data.thickness_mm, data.heat_treated
        )
    obj = Material(
        id=gen_uuid(),
        name=name,
        species=data.species,
        grade=data.grade,
        unit=unit,
        material_type=mat_type,
        length_mm=data.length_mm,
        width_mm=data.width_mm,
        thickness_mm=data.thickness_mm,
        circumference_mm=data.circumference_mm,
        heat_treated=data.heat_treated,
        cost_per_unit=cost_per_unit,
    )
    db.add(obj)
    await db.commit()
    await db.refresh(obj)
    return obj


@router.put("/materials/{id}")
async def update_material(id: str, data: MaterialIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Material, id)
    if not obj:
        raise HTTPException(404, "Material not found")
    mat_type = data.material_type.upper()
    if mat_type in ("LOG", "TIMBER"):
        unit = data.unit.upper() if data.unit.upper() in ("CFT", "CBM") else "CFT"
        cost_per_unit = 0.0
    elif mat_type == "PLYWOOD":
        unit = "SQFT"
        if not data.cost_per_unit or data.cost_per_unit <= 0:
            raise HTTPException(
                422, "Cost per unit is required for PLYWOOD materials")
        cost_per_unit = round(data.cost_per_unit, 2)
    else:  # CONSUMABLE
        unit = "NOS"
        if not data.cost_per_unit or data.cost_per_unit <= 0:
            raise HTTPException(
                422, f"Cost per unit is required for {mat_type} materials")
        cost_per_unit = round(data.cost_per_unit, 2)
        if not data.grade or not data.grade.strip():
            raise HTTPException(
                422, "Description is required for consumable materials")

    obj.species = data.species
    obj.grade = data.grade
    obj.unit = unit
    obj.material_type = mat_type
    obj.length_mm = data.length_mm
    obj.width_mm = data.width_mm
    obj.thickness_mm = data.thickness_mm
    obj.circumference_mm = data.circumference_mm
    obj.heat_treated = data.heat_treated
    obj.cost_per_unit = cost_per_unit
    if mat_type == "CONSUMABLE":
        obj.name = data.name or (data.grade or "").strip()
    elif mat_type == "PLYWOOD":
        t = int(data.thickness_mm) if data.thickness_mm else 0
        obj.name = data.name or (f"{t} MM Plywood" if t else "Plywood")
    else:
        obj.name = data.name or generate_material_code(
            data.species or "", data.length_mm, data.width_mm, data.thickness_mm, data.heat_treated
        )
    await db.commit()
    await db.refresh(obj)
    return obj


@router.patch("/materials/{id}/toggle-active")
async def toggle_material_active(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Material, id)
    if not obj:
        raise HTTPException(404, "Material not found")
    obj.is_active = not obj.is_active
    await db.commit()
    return {"id": obj.id, "is_active": obj.is_active}


@router.delete("/materials/{id}")
async def delete_material(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Material, id)
    if not obj:
        raise HTTPException(404, "Material not found")
    obj.is_active = False
    await db.commit()
    return {"success": True}


class EnsureTimberIn(BaseModel):
    species_id: str
    length_mm: float
    width_mm: float
    thickness_mm: float
    heat_treated: bool = False


@router.post("/materials/ensure-timber")
async def ensure_timber_material(
    data: EnsureTimberIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Find or create a TIMBER material matching species + dimensions."""
    sp = await db.get(Species, data.species_id)
    if not sp:
        raise HTTPException(404, "Species not found")

    # Look for existing active TIMBER with same species + dims
    result = await db.execute(
        select(Material).where(
            Material.material_type == "TIMBER",
            Material.species == sp.wood_code,
            Material.length_mm == data.length_mm,
            Material.width_mm == data.width_mm,
            Material.thickness_mm == data.thickness_mm,
            Material.heat_treated == data.heat_treated,
            Material.is_active == True,
        )
    )
    existing = result.scalars().first()
    if existing:
        return existing

    # Create new TIMBER material
    name = generate_material_code(
        sp.wood_code, data.length_mm, data.width_mm, data.thickness_mm, data.heat_treated
    )
    obj = Material(
        id=gen_uuid(),
        name=name,
        species=sp.wood_code,
        unit="CFT",
        material_type="TIMBER",
        length_mm=data.length_mm,
        width_mm=data.width_mm,
        thickness_mm=data.thickness_mm,
        heat_treated=data.heat_treated,
        cost_per_unit=0.0,
    )
    db.add(obj)
    await db.commit()
    await db.refresh(obj)
    return obj


# ── Machines ───────────────────────────────────────────────────────────────

class MachineIn(BaseModel):
    name: str
    machine_type: str
    capacity_hours_per_day: float = 9.0
    notes: Optional[str] = None


@router.get("/machines")
async def list_machines(db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    result = await db.execute(select(Machine).order_by(Machine.is_active.desc(), Machine.name))
    return result.scalars().all()


@router.post("/machines")
async def create_machine(data: MachineIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = Machine(id=gen_uuid(), **data.model_dump())
    db.add(obj)
    await db.commit()
    await db.refresh(obj)
    return obj


@router.put("/machines/{id}")
async def update_machine(id: str, data: MachineIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Machine, id)
    if not obj:
        raise HTTPException(404, "Machine not found")
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(obj, k, v)
    await db.commit()
    await db.refresh(obj)
    return obj


@router.patch("/machines/{id}/toggle-active")
async def toggle_machine_active(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Machine, id)
    if not obj:
        raise HTTPException(404, "Machine not found")
    obj.is_active = not obj.is_active
    await db.commit()
    return {"id": obj.id, "is_active": obj.is_active}


@router.delete("/machines/{id}")
async def delete_machine(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Machine, id)
    if not obj:
        raise HTTPException(404, "Machine not found")
    obj.is_active = False
    await db.commit()
    return {"success": True}


# ── Worker Roles ───────────────────────────────────────────────────────────

class WorkerRoleIn(BaseModel):
    role_name: str
    count: int = 1
    hours_per_day: float = 9.0
    cost_per_hour: float = 0.0


@router.get("/worker-roles")
async def list_worker_roles(db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    result = await db.execute(select(WorkerRole).order_by(WorkerRole.is_active.desc(), WorkerRole.role_name))
    return result.scalars().all()


@router.post("/worker-roles")
async def create_worker_role(data: WorkerRoleIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = WorkerRole(id=gen_uuid(), **data.model_dump())
    db.add(obj)
    await db.commit()
    await db.refresh(obj)
    return obj


@router.put("/worker-roles/{id}")
async def update_worker_role(id: str, data: WorkerRoleIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(WorkerRole, id)
    if not obj:
        raise HTTPException(404, "Worker role not found")
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(obj, k, v)
    await db.commit()
    await db.refresh(obj)
    return obj


@router.patch("/worker-roles/{id}/toggle-active")
async def toggle_worker_role_active(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(WorkerRole, id)
    if not obj:
        raise HTTPException(404, "Worker role not found")
    obj.is_active = not obj.is_active
    await db.commit()
    return {"id": obj.id, "is_active": obj.is_active}


@router.delete("/worker-roles/{id}")
async def delete_worker_role(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(WorkerRole, id)
    if not obj:
        raise HTTPException(404, "Worker role not found")
    obj.is_active = False
    await db.commit()
    return {"success": True}


# ── Products ───────────────────────────────────────────────────────────────

class ProductIn(BaseModel):
    model_config = {"extra": "ignore"}
    name: str
    product_type: str = ""
    description: Optional[str] = None
    base_price: float = 0.0
    overhead_pct: float = 15.0
    margin_pct: float = 20.0


@router.get("/products")
async def list_products(db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    result = await db.execute(select(Product).order_by(Product.is_active.desc(), Product.name))
    return result.scalars().all()


@router.post("/products")
async def create_product(data: ProductIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = Product(id=gen_uuid(), **data.model_dump())
    db.add(obj)
    await db.commit()
    await db.refresh(obj)
    return obj


@router.put("/products/{id}")
async def update_product(id: str, data: ProductIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Product, id)
    if not obj:
        raise HTTPException(404, "Product not found")
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(obj, k, v)
    await db.commit()
    await db.refresh(obj)
    return obj


@router.patch("/products/{id}/toggle-active")
async def toggle_product_active(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Product, id)
    if not obj:
        raise HTTPException(404, "Product not found")
    obj.is_active = not obj.is_active
    await db.commit()
    return {"id": obj.id, "is_active": obj.is_active}


@router.delete("/products/{id}")
async def delete_product(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Product, id)
    if not obj:
        raise HTTPException(404, "Product not found")
    obj.is_active = False
    await db.commit()
    return {"success": True}


@router.get("/products/{id}/base-cost")
async def get_product_base_cost(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    """Compute material-only cost from the product's standard BOM (no overhead/profit)."""
    from app.models.pricing import Species as SpeciesModel
    from app.services.pricing_engine import compute as engine_compute, MissingCostConfigError
    from app.api.pricing import _bom_items_for_compute

    bom_result = await db.execute(
        select(BOM).where(BOM.product_id == id,
                          BOM.is_active == True, BOM.is_custom == False)
    )
    bom = bom_result.scalars().first()
    if not bom:
        return {"material_cost": None, "has_bom": False}

    species_result = await db.execute(select(SpeciesModel).where(SpeciesModel.is_active == True))
    species_costs = [
        {"wood_code": s.wood_code, "cost_per_unit_nt": s.cost_per_unit_nt,
            "cost_per_unit_ht": s.cost_per_unit_ht}
        for s in species_result.scalars().all()
    ]

    items = await _bom_items_for_compute(bom.id, db)
    zero_config = {"delivery_charge": 0, "handling_charge": 0,
                   "overhead_rs": 0, "profit_pct": 0}
    try:
        result = engine_compute(items, zero_config, species_costs)
        return {"material_cost": result["material_cost"], "has_bom": True, "lines": result["lines"]}
    except MissingCostConfigError:
        return {"material_cost": None, "has_bom": True, "error": "missing_species_cost"}


# ── BOMs ───────────────────────────────────────────────────────────────────

class BOMItemIn(BaseModel):
    model_config = {"extra": "ignore"}
    material_id: str
    quantity: int
    unit: str
    req_length_mm: Optional[float] = None
    req_width_mm: Optional[float] = None
    req_thickness_mm: Optional[float] = None
    tolerance_pct: float = 2.0
    notes: Optional[str] = None


class BOMOperationIn(BaseModel):
    sequence: int
    operation_name: str
    operation_type: str
    machine_type_required: Optional[str] = None
    worker_role_required: Optional[str] = None
    time_per_unit_hours: float
    is_seasoning: bool = False
    seasoning_days: Optional[int] = None
    notes: Optional[str] = None


class BOMIn(BaseModel):
    product_id: str
    version: str = "1.0"
    is_custom: bool = False
    customer_drawing_ref: Optional[str] = None
    notes: Optional[str] = None
    items: list[BOMItemIn] = []
    operations: list[BOMOperationIn] = []


@router.get("/boms")
async def list_boms(db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    result = await db.execute(select(BOM).where(BOM.is_active == True))
    boms = result.scalars().all()
    # Enrich with product name
    out = []
    for b in boms:
        prod = await db.get(Product, b.product_id)
        item_count_result = await db.execute(
            select(func.count()).select_from(
                BOMItem).where(BOMItem.bom_id == b.id)
        )
        out.append({
            "id": b.id, "product_id": b.product_id,
            "product_name": prod.name if prod else "",
            "name": f"{prod.name if prod else 'Unknown'} v{b.version}",
            "version": b.version, "is_custom": b.is_custom,
            "notes": b.notes, "is_active": b.is_active,
            "item_count": item_count_result.scalar() or 0,
        })
    return out


@router.get("/boms/{bom_id}")
async def get_bom(bom_id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    bom = await db.get(BOM, bom_id)
    if not bom:
        raise HTTPException(404, "BOM not found")
    items_result = await db.execute(select(BOMItem).where(BOMItem.bom_id == bom_id))
    ops_result = await db.execute(
        select(BOMOperation).where(BOMOperation.bom_id ==
                                   bom_id).order_by(BOMOperation.sequence)
    )
    items = items_result.scalars().all()
    # Enrich items with material name
    enriched_items = []
    for it in items:
        mat = await db.get(Material, it.material_id)
        enriched_items.append({
            "id": it.id, "material_id": it.material_id,
            "material_name": mat.name if mat else "",
            "material_type": mat.material_type if mat else "",
            "quantity": it.quantity, "unit": it.unit,
            "req_length_mm": it.req_length_mm, "req_width_mm": it.req_width_mm,
            "req_thickness_mm": it.req_thickness_mm, "tolerance_pct": it.tolerance_pct,
        })
    return {
        "bom": bom,
        "items": enriched_items,
        "operations": ops_result.scalars().all(),
    }


@router.post("/boms")
async def create_bom(data: BOMIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    # Deactivate any existing active BOMs for this product to prevent duplicates
    existing_result = await db.execute(
        select(BOM).where(BOM.product_id ==
                          data.product_id, BOM.is_active == True)
    )
    for existing_bom in existing_result.scalars().all():
        existing_bom.is_active = False
    await db.flush()

    bom = BOM(
        id=gen_uuid(), product_id=data.product_id, version=data.version,
        is_custom=data.is_custom, customer_drawing_ref=data.customer_drawing_ref,
        notes=data.notes,
    )
    db.add(bom)
    await db.flush()
    for it in data.items:
        db.add(BOMItem(id=gen_uuid(), bom_id=bom.id, **it.model_dump()))
    for op in data.operations:
        db.add(BOMOperation(id=gen_uuid(), bom_id=bom.id, **op.model_dump()))
    await db.commit()
    return {"id": bom.id, "product_id": bom.product_id, "version": bom.version}


@router.put("/boms/{bom_id}")
async def update_bom(bom_id: str, data: BOMIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    bom = await db.get(BOM, bom_id)
    if not bom:
        raise HTTPException(404, "BOM not found")
    bom.version = data.version
    bom.is_custom = data.is_custom
    bom.customer_drawing_ref = data.customer_drawing_ref
    bom.notes = data.notes
    # Replace items and operations
    items_result = await db.execute(select(BOMItem).where(BOMItem.bom_id == bom_id))
    for it in items_result.scalars().all():
        await db.delete(it)
    ops_result = await db.execute(select(BOMOperation).where(BOMOperation.bom_id == bom_id))
    for op in ops_result.scalars().all():
        await db.delete(op)
    await db.flush()
    for it in data.items:
        db.add(BOMItem(id=gen_uuid(), bom_id=bom_id, **it.model_dump()))
    for op in data.operations:
        db.add(BOMOperation(id=gen_uuid(), bom_id=bom_id, **op.model_dump()))
    await db.commit()
    return {"id": bom_id, "success": True}


@router.delete("/boms/{bom_id}")
async def delete_bom(bom_id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    bom = await db.get(BOM, bom_id)
    if not bom:
        raise HTTPException(404, "BOM not found")
    bom.is_active = False
    await db.commit()
    return {"success": True}


# ── Species ────────────────────────────────────────────────────────────────


class SpeciesIn(BaseModel):
    wood_code: str
    common_name: str
    scientific_name: Optional[str] = None
    cost_per_unit_nt: float = 0.0
    cost_per_unit_ht: float = 0.0


@router.get("/species")
async def list_species(db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    result = await db.execute(select(Species).where(Species.is_active == True).order_by(Species.wood_code))
    return result.scalars().all()


@router.post("/species")
async def create_species(data: SpeciesIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    if not _re.match(r'^[A-Z0-9]{2,4}$', data.wood_code):
        raise HTTPException(
            422, "wood_code must be 2–4 uppercase alphanumeric characters")
    existing = await db.execute(select(Species).where(Species.wood_code == data.wood_code, Species.is_active == True))
    if existing.scalar_one_or_none():
        raise HTTPException(
            422, f"wood_code '{data.wood_code}' already exists")
    obj = Species(id=gen_uuid(), **data.model_dump())
    db.add(obj)
    await db.commit()
    await db.refresh(obj)
    return obj


@router.put("/species/{id}")
async def update_species(id: str, data: SpeciesIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Species, id)
    if not obj:
        raise HTTPException(404, "Species not found")
    if not _re.match(r'^[A-Z0-9]{2,4}$', data.wood_code):
        raise HTTPException(
            422, "wood_code must be 2–4 uppercase alphanumeric characters")
    # Check uniqueness excluding self
    dup = await db.execute(select(Species).where(Species.wood_code == data.wood_code, Species.id != id, Species.is_active == True))
    if dup.scalar_one_or_none():
        raise HTTPException(
            422, f"wood_code '{data.wood_code}' already exists")
    for k, v in data.model_dump().items():
        setattr(obj, k, v)
    await db.commit()
    await db.refresh(obj)
    return obj


@router.patch("/species/{id}/toggle-active")
async def toggle_species_active(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Species, id)
    if not obj:
        raise HTTPException(404, "Species not found")
    obj.is_active = not obj.is_active
    await db.commit()
    return {"id": obj.id, "is_active": obj.is_active}


@router.delete("/species/{id}")
async def delete_species(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    obj = await db.get(Species, id)
    if not obj:
        raise HTTPException(404, "Species not found")
    obj.is_active = False
    await db.commit()
    return {"success": True}


# ── Product BOM (inline) ───────────────────────────────────────────────────

@router.get("/products/{id}/bom")
async def get_product_bom(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    """Return the active BOM for a product, or {bom: null} if none."""
    bom_result = await db.execute(
        select(BOM).where(BOM.product_id == id, BOM.is_active == True)
    )
    bom = bom_result.scalars().first()
    if not bom:
        return {"bom": None, "items": [], "operations": []}
    items_result = await db.execute(select(BOMItem).where(BOMItem.bom_id == bom.id))
    ops_result = await db.execute(
        select(BOMOperation).where(BOMOperation.bom_id ==
                                   bom.id).order_by(BOMOperation.sequence)
    )
    items = items_result.scalars().all()
    enriched = []
    for it in items:
        mat = await db.get(Material, it.material_id)
        item_data = {
            "id": it.id, "material_id": it.material_id,
            "material_name": mat.name if mat else "",
            "material_type": mat.material_type if mat else "",
            "species": mat.species if mat else None,
            "heat_treated": mat.heat_treated if mat else False,
            "quantity": it.quantity, "unit": it.unit,
            "req_length_mm": it.req_length_mm, "req_width_mm": it.req_width_mm,
            "req_thickness_mm": it.req_thickness_mm, "tolerance_pct": it.tolerance_pct,
            "notes": it.notes,
        }
        # Resolve species_id for TIMBER items
        if mat and mat.material_type == "TIMBER" and mat.species:
            sp_result = await db.execute(
                select(Species).where(Species.wood_code == mat.species)
            )
            sp = sp_result.scalars().first()
            item_data["species_id"] = sp.id if sp else None
        enriched.append(item_data)
    return {"bom": bom, "items": enriched, "operations": ops_result.scalars().all()}
