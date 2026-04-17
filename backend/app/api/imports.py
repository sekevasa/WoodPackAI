"""
Import APIs: Excel upload and Tally sync endpoints.
"""
from fastapi import APIRouter, Depends, UploadFile, File, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.core.database import get_db
from app.core.auth import get_current_user
from app.core.events import broadcast
from app.integrations.excel_importer import (
    parse_customer_master, parse_supplier_master, parse_material_catalog,
    parse_supplier_material_mapping, parse_machine_master, parse_worker_roles,
    parse_product_catalog, parse_bom_master, parse_inventory_snapshot,
)
from app.integrations.tally_client import sync_tally_data
from app.models.master import (
    Customer, Supplier, Material, SupplierMaterial,
    Machine, WorkerRole, Product, BOM, BOMItem, BOMOperation,
)
from app.models.inventory import Inventory
from app.models.base_model import gen_uuid

router = APIRouter(prefix="/imports", tags=["imports"])


# ── Excel Imports ──────────────────────────────────────────────────────────

@router.post("/excel/customers")
async def import_customers(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    data = parse_customer_master(await file.read())
    created = 0
    for row in data:
        obj = Customer(id=gen_uuid(), **row)
        db.add(obj)
        created += 1
    await db.commit()
    return {"imported": created}


@router.post("/excel/suppliers")
async def import_suppliers(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    data = parse_supplier_master(await file.read())
    created = 0
    for row in data:
        obj = Supplier(id=gen_uuid(), **row)
        db.add(obj)
        created += 1
    await db.commit()
    return {"imported": created}


@router.post("/excel/materials")
async def import_materials(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    data = parse_material_catalog(await file.read())
    created = 0
    for row in data:
        obj = Material(id=gen_uuid(), **row)
        db.add(obj)
        created += 1
    await db.commit()
    return {"imported": created}


@router.post("/excel/supplier-materials")
async def import_supplier_materials(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    data = parse_supplier_material_mapping(await file.read())
    created, skipped = 0, 0
    for row in data:
        sup = (await db.execute(select(Supplier).where(Supplier.name == row["supplier_name"]))).scalar_one_or_none()
        mat = (await db.execute(select(Material).where(Material.name == row["material_name"]))).scalar_one_or_none()
        if not sup or not mat:
            skipped += 1
            continue
        obj = SupplierMaterial(
            id=gen_uuid(),
            supplier_id=sup.id,
            material_id=mat.id,
            unit_price=row["unit_price"],
            lead_time_days=row["lead_time_days"],
            min_order_qty=row.get("min_order_qty"),
            heat_treatment_available=row["heat_treatment_available"],
        )
        db.add(obj)
        created += 1
    await db.commit()
    return {"imported": created, "skipped": skipped}


@router.post("/excel/machines")
async def import_machines(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    data = parse_machine_master(await file.read())
    created = 0
    for row in data:
        obj = Machine(id=gen_uuid(), **row)
        db.add(obj)
        created += 1
    await db.commit()
    return {"imported": created}


@router.post("/excel/worker-roles")
async def import_worker_roles(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    data = parse_worker_roles(await file.read())
    created = 0
    for row in data:
        obj = WorkerRole(id=gen_uuid(), **row)
        db.add(obj)
        created += 1
    await db.commit()
    return {"imported": created}


@router.post("/excel/products")
async def import_products(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    data = parse_product_catalog(await file.read())
    created = 0
    for row in data:
        obj = Product(id=gen_uuid(), **row)
        db.add(obj)
        created += 1
    await db.commit()
    return {"imported": created}


@router.post("/excel/boms")
async def import_boms(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    data = parse_bom_master(await file.read())
    bom_map = {}
    created_boms, created_items, created_ops = 0, 0, 0

    for bom_row in data["boms"]:
        prod = (await db.execute(select(Product).where(Product.name == bom_row["product_name"]))).scalar_one_or_none()
        if not prod:
            continue
        bom = BOM(
            id=gen_uuid(),
            product_id=prod.id,
            version=bom_row["version"],
            is_custom=bom_row["is_custom"],
            customer_drawing_ref=bom_row["customer_drawing_ref"],
            notes=bom_row["notes"],
        )
        db.add(bom)
        bom_map[(bom_row["product_name"], bom_row["version"])] = bom.id
        created_boms += 1

    await db.flush()

    for item_row in data["bom_items"]:
        bom_id = bom_map.get(
            (item_row["bom_product_name"], item_row["bom_version"]))
        mat = (await db.execute(select(Material).where(Material.name == item_row["material_name"]))).scalar_one_or_none()
        if not bom_id or not mat:
            continue
        obj = BOMItem(
            id=gen_uuid(),
            bom_id=bom_id,
            material_id=mat.id,
            quantity=item_row["quantity"],
            unit=item_row["unit"],
            req_length_mm=item_row.get("req_length_mm"),
            req_width_mm=item_row.get("req_width_mm"),
            req_thickness_mm=item_row.get("req_thickness_mm"),
            tolerance_pct=item_row.get("tolerance_pct", 2.0),
        )
        db.add(obj)
        created_items += 1

    for op_row in data["bom_operations"]:
        bom_id = bom_map.get(
            (op_row["bom_product_name"], op_row["bom_version"]))
        if not bom_id:
            continue
        obj = BOMOperation(
            id=gen_uuid(),
            bom_id=bom_id,
            sequence=op_row["sequence"],
            operation_name=op_row["operation_name"],
            operation_type=op_row["operation_type"],
            machine_type_required=op_row.get("machine_type_required"),
            worker_role_required=op_row.get("worker_role_required"),
            time_per_unit_hours=op_row["time_per_unit_hours"],
            is_seasoning=op_row["is_seasoning"],
            seasoning_days=op_row.get("seasoning_days"),
        )
        db.add(obj)
        created_ops += 1

    await db.commit()
    return {"boms": created_boms, "bom_items": created_items, "bom_operations": created_ops}


@router.post("/excel/inventory")
async def import_inventory(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    data = parse_inventory_snapshot(await file.read())
    created, skipped = 0, 0
    for row in data:
        mat = (await db.execute(select(Material).where(Material.name == row["material_name"]))).scalar_one_or_none()
        if not mat:
            skipped += 1
            continue
        # Upsert: update if exists
        existing = (await db.execute(select(Inventory).where(Inventory.material_id == mat.id))).scalar_one_or_none()
        if existing:
            existing.quantity_available = row["quantity_available"]
            existing.quantity_reserved = row["quantity_reserved"]
            existing.quantity_in_seasoning = row["quantity_in_seasoning"]
            existing.unit = row["unit"]
            existing.location = row["location"]
        else:
            obj = Inventory(
                id=gen_uuid(),
                material_id=mat.id,
                quantity_available=row["quantity_available"],
                quantity_reserved=row["quantity_reserved"],
                quantity_in_seasoning=row["quantity_in_seasoning"],
                unit=row["unit"],
                location=row["location"],
            )
            db.add(obj)
        created += 1
    await db.commit()
    await broadcast("plan_refresh", {"reason": "inventory_imported", "imported": created, "skipped": skipped})
    return {"imported": created, "skipped": skipped}


# ── Tally Sync ─────────────────────────────────────────────────────────────

@router.post("/tally/sync")
async def tally_sync(
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Sync data from TallyPrime (currently returns dummy data).
    When Tally is available, this will call the real XML API.
    """
    tally_data = sync_tally_data()
    created = {"customers": 0, "suppliers": 0}

    for c in tally_data.get("customers", []):
        existing = (await db.execute(select(Customer).where(Customer.name == c["name"]))).scalar_one_or_none()
        if not existing:
            obj = Customer(
                id=gen_uuid(),
                name=c["name"],
                gst_number=c.get("gst_number"),
                email=c.get("email"),
                phone=c.get("phone"),
                address=c.get("address"),
                contact_person=c.get("contact_person"),
            )
            db.add(obj)
            created["customers"] += 1

    for s in tally_data.get("suppliers", []):
        existing = (await db.execute(select(Supplier).where(Supplier.name == s["name"]))).scalar_one_or_none()
        if not existing:
            obj = Supplier(
                id=gen_uuid(),
                name=s["name"],
                gst_number=s.get("gst_number"),
                email=s.get("email"),
                phone=s.get("phone"),
                address=s.get("address"),
                contact_person=s.get("contact_person"),
                is_preferred=s.get("is_preferred", False),
            )
            db.add(obj)
            created["suppliers"] += 1

    await db.commit()
    await broadcast("plan_refresh", {"reason": "tally_synced"})
    return {
        "source": tally_data["source"],
        "synced_at": tally_data["synced_at"],
        "created": created,
    }


@router.get("/tally/preview")
async def tally_preview(user: dict = Depends(get_current_user)):
    """Preview what Tally sync would import without committing."""
    return sync_tally_data()
