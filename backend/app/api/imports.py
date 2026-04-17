"""
Import APIs: Excel upload and Tally sync endpoints.
"""
import io
from fastapi import APIRouter, Depends, UploadFile, File, HTTPException
from fastapi.responses import StreamingResponse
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


# ── Template Download ──────────────────────────────────────────────────────

TEMPLATE_DEFS: dict[str, dict] = {
    "customers": {
        "columns": ["name", "gst_number", "email", "phone", "address", "contact_person"],
        "validations": {},
    },
    "suppliers": {
        "columns": ["name", "gst_number", "email", "phone", "address", "contact_person", "is_preferred"],
        "validations": {"is_preferred": ["yes", "no"]},
    },
    "materials": {
        "columns": ["name", "species", "grade", "unit", "material_type", "length_mm", "width_mm", "thickness_mm", "cost_per_unit", "heat_treated"],
        "validations": {
            "unit": ["CFT", "CBM", "SQFT", "NOS"],
            "material_type": ["LOG", "TIMBER", "PLYWOOD", "CONSUMABLE"],
            "heat_treated": ["yes", "no"],
        },
    },
    "products": {
        "columns": ["name", "product_type", "description", "base_price", "overhead_pct", "margin_pct"],
        "validations": {"product_type": ["PALLET", "CRATE", "BOX", "CUSTOM"]},
    },
    "machines": {
        "columns": ["name", "machine_type", "capacity_hours_per_day", "notes"],
        "validations": {"machine_type": ["BAND_SAW", "CIRCULAR_SAW", "PLANER", "THICKNESSER", "ROUTER", "LATHE", "DRILL_PRESS", "SANDER", "OTHER"]},
    },
    "worker_roles": {
        "columns": ["role_name", "count", "hours_per_day", "cost_per_hour"],
        "validations": {},
    },
    "boms": {
        "sheets": [
            {"name": "BOM", "columns": ["product_name", "version", "is_custom",
                                        "customer_drawing_ref", "notes"], "validations": {"is_custom": ["yes", "no"]}},
            {"name": "BOM_Items", "columns": ["bom_product_name", "bom_version", "material_name", "quantity", "unit", "req_length_mm",
                                              "req_width_mm", "req_thickness_mm", "tolerance_pct"], "validations": {"unit": ["CFT", "SQFT", "PCS", "KG", "MTR", "NOS"]}},
            {"name": "BOM_Operations", "columns": ["bom_product_name", "bom_version", "sequence", "operation_name", "operation_type", "machine_type_required", "worker_role_required", "time_per_unit_hours",
                                                   "is_seasoning", "seasoning_days"], "validations": {"operation_type": ["CUTTING", "SEASONING", "PLANING", "HEAT_STAMPING", "NAILING", "ASSEMBLY", "QC"], "is_seasoning": ["yes", "no"]}},
        ],
    },
}


def _build_template_sheet(ws, columns: list[str], validations: dict[str, list[str]], rows: int = 50):
    """Write headers and add dropdown data validations using openpyxl."""
    from openpyxl.worksheet.datavalidation import DataValidation
    from openpyxl.styles import Font, PatternFill

    header_font = Font(bold=True, size=11)
    header_fill = PatternFill(start_color="E2E8F0",
                              end_color="E2E8F0", fill_type="solid")

    for ci, col_name in enumerate(columns, 1):
        cell = ws.cell(row=1, column=ci, value=col_name)
        cell.font = header_font
        cell.fill = header_fill

    # Add data validations
    for col_name, options in validations.items():
        if col_name not in columns:
            continue
        ci = columns.index(col_name) + 1
        col_letter = ws.cell(row=1, column=ci).column_letter
        dv = DataValidation(
            type="list",
            formula1=f'"{",".join(options)}"',
            allow_blank=True,
            # False = show dropdown in Excel (counterintuitive)
            showDropDown=False,
            showErrorMessage=True,
            errorTitle="Invalid value",
            error=f"Allowed: {', '.join(options)}",
        )
        dv.sqref = f"{col_letter}2:{col_letter}{rows + 1}"
        ws.add_data_validation(dv)

    # Auto-size columns
    for ci, col_name in enumerate(columns, 1):
        ws.column_dimensions[ws.cell(row=1, column=ci).column_letter].width = max(
            len(col_name) + 4, 14)


@router.get("/template/{import_type}")
async def download_template(import_type: str, user: dict = Depends(get_current_user)):
    """Generate and return an Excel template with dropdown validations for the given import type."""
    import openpyxl

    tmpl = TEMPLATE_DEFS.get(import_type)
    if not tmpl:
        raise HTTPException(404, f"Unknown import type: {import_type}")

    wb = openpyxl.Workbook()

    if "sheets" in tmpl:
        # Multi-sheet template (BOMs)
        for idx, sheet_def in enumerate(tmpl["sheets"]):
            if idx == 0:
                ws = wb.active
                ws.title = sheet_def["name"]
            else:
                ws = wb.create_sheet(title=sheet_def["name"])
            _build_template_sheet(
                ws, sheet_def["columns"], sheet_def.get("validations", {}))
    else:
        ws = wb.active
        ws.title = "Sheet1"
        _build_template_sheet(ws, tmpl["columns"], tmpl.get("validations", {}))

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)

    filename = f"{import_type}_template.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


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
