"""
Excel import handlers for all master data templates.
Each function validates and returns structured data ready for DB insert.
"""
import io
from typing import Any
import openpyxl
from fastapi import UploadFile, HTTPException


def _load_workbook(file_bytes: bytes) -> openpyxl.Workbook:
    return openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)


def _sheet_to_dicts(ws) -> list[dict]:
    """Convert worksheet rows to list of dicts using first row as headers."""
    headers = [str(cell.value).strip() if cell.value else "" for cell in ws[1]]
    rows = []
    for row in ws.iter_rows(min_row=2, values_only=True):
        if all(v is None for v in row):
            continue
        rows.append({headers[i]: row[i] for i in range(len(headers))})
    return rows


# ── Customer Master ────────────────────────────────────────────────────────
# Expected columns: name, gst_number, email, phone, address, contact_person

def parse_customer_master(file_bytes: bytes) -> list[dict]:
    wb = _load_workbook(file_bytes)
    ws = wb.active
    rows = _sheet_to_dicts(ws)
    result = []
    for i, row in enumerate(rows, 2):
        if not row.get("name"):
            raise HTTPException(400, f"Row {i}: 'name' is required")
        result.append({
            "name": str(row["name"]),
            "gst_number": str(row.get("gst_number") or ""),
            "email": str(row.get("email") or ""),
            "phone": str(row.get("phone") or ""),
            "address": str(row.get("address") or ""),
            "contact_person": str(row.get("contact_person") or ""),
        })
    return result


# ── Supplier Master ────────────────────────────────────────────────────────
# Expected columns: name, gst_number, email, phone, address, contact_person, is_preferred

def parse_supplier_master(file_bytes: bytes) -> list[dict]:
    wb = _load_workbook(file_bytes)
    ws = wb.active
    rows = _sheet_to_dicts(ws)
    result = []
    for i, row in enumerate(rows, 2):
        if not row.get("name"):
            raise HTTPException(400, f"Row {i}: 'name' is required")
        result.append({
            "name": str(row["name"]),
            "gst_number": str(row.get("gst_number") or ""),
            "email": str(row.get("email") or ""),
            "phone": str(row.get("phone") or ""),
            "address": str(row.get("address") or ""),
            "contact_person": str(row.get("contact_person") or ""),
            "is_preferred": str(row.get("is_preferred") or "").lower() in ("yes", "true", "1"),
        })
    return result


# ── Material Catalog ───────────────────────────────────────────────────────
# Expected columns: name, species, grade, unit, material_type,
#                   length_mm, width_mm, thickness_mm, cost_per_unit

def parse_material_catalog(file_bytes: bytes) -> list[dict]:
    wb = _load_workbook(file_bytes)
    ws = wb.active
    rows = _sheet_to_dicts(ws)
    result = []
    for i, row in enumerate(rows, 2):
        if not row.get("name") or not row.get("unit") or not row.get("material_type"):
            raise HTTPException(
                400, f"Row {i}: name, unit, material_type are required")
        result.append({
            "name": str(row["name"]),
            "species": str(row.get("species") or ""),
            "grade": str(row.get("grade") or ""),
            "unit": str(row["unit"]).upper(),
            "material_type": str(row["material_type"]).upper(),
            "length_mm": float(row["length_mm"]) if row.get("length_mm") else None,
            "width_mm": float(row["width_mm"]) if row.get("width_mm") else None,
            "thickness_mm": float(row["thickness_mm"]) if row.get("thickness_mm") else None,
            "cost_per_unit": float(row.get("cost_per_unit") or 0),
            "heat_treated": str(row.get("heat_treated") or "").lower() in ("yes", "true", "1", "ht"),
        })
    return result


# ── Supplier-Material Mapping ──────────────────────────────────────────────
# Expected columns: supplier_name, material_name, unit_price, lead_time_days,
#                   min_order_qty, heat_treatment_available

def parse_supplier_material_mapping(file_bytes: bytes) -> list[dict]:
    wb = _load_workbook(file_bytes)
    ws = wb.active
    rows = _sheet_to_dicts(ws)
    result = []
    for i, row in enumerate(rows, 2):
        if not row.get("supplier_name") or not row.get("material_name"):
            raise HTTPException(
                400, f"Row {i}: supplier_name and material_name are required")
        result.append({
            "supplier_name": str(row["supplier_name"]),
            "material_name": str(row["material_name"]),
            "unit_price": float(row.get("unit_price") or 0),
            "lead_time_days": int(row.get("lead_time_days") or 7),
            "min_order_qty": float(row["min_order_qty"]) if row.get("min_order_qty") else None,
            "heat_treatment_available": str(row.get("heat_treatment_available") or "").lower() in ("yes", "true", "1"),
        })
    return result


# ── Machine Master ─────────────────────────────────────────────────────────
# Expected columns: name, machine_type, capacity_hours_per_day, notes

def parse_machine_master(file_bytes: bytes) -> list[dict]:
    wb = _load_workbook(file_bytes)
    ws = wb.active
    rows = _sheet_to_dicts(ws)
    result = []
    for i, row in enumerate(rows, 2):
        if not row.get("name") or not row.get("machine_type"):
            raise HTTPException(
                400, f"Row {i}: name and machine_type are required")
        result.append({
            "name": str(row["name"]),
            "machine_type": str(row["machine_type"]).upper(),
            "capacity_hours_per_day": float(row.get("capacity_hours_per_day") or 8),
            "notes": str(row.get("notes") or ""),
        })
    return result


# ── Worker Role Master ─────────────────────────────────────────────────────
# Expected columns: role_name, count, hours_per_day, cost_per_hour

def parse_worker_roles(file_bytes: bytes) -> list[dict]:
    wb = _load_workbook(file_bytes)
    ws = wb.active
    rows = _sheet_to_dicts(ws)
    result = []
    for i, row in enumerate(rows, 2):
        if not row.get("role_name"):
            raise HTTPException(400, f"Row {i}: role_name is required")
        result.append({
            "role_name": str(row["role_name"]),
            "count": int(row.get("count") or 1),
            "hours_per_day": float(row.get("hours_per_day") or 9),
            "cost_per_hour": float(row.get("cost_per_hour") or 0),
        })
    return result


# ── Product Catalog ────────────────────────────────────────────────────────
# Expected columns: name, product_type, description, base_price, overhead_pct, margin_pct

def parse_product_catalog(file_bytes: bytes) -> list[dict]:
    wb = _load_workbook(file_bytes)
    ws = wb.active
    rows = _sheet_to_dicts(ws)
    result = []
    for i, row in enumerate(rows, 2):
        if not row.get("name") or not row.get("product_type"):
            raise HTTPException(
                400, f"Row {i}: name and product_type are required")
        result.append({
            "name": str(row["name"]),
            "product_type": str(row["product_type"]).upper(),
            "description": str(row.get("description") or ""),
            "base_price": float(row.get("base_price") or 0),
            "overhead_pct": float(row.get("overhead_pct") or 15),
            "margin_pct": float(row.get("margin_pct") or 20),
        })
    return result


# ── BOM Master ─────────────────────────────────────────────────────────────
# Sheet 1 "BOM": product_name, version, is_custom, customer_drawing_ref, notes
# Sheet 2 "BOM_Items": bom_product_name, bom_version, material_name, quantity, unit,
#                       req_length_mm, req_width_mm, req_thickness_mm, tolerance_pct
# Sheet 3 "BOM_Operations": bom_product_name, bom_version, sequence, operation_name,
#                            operation_type, machine_type_required, worker_role_required,
#                            time_per_unit_hours, is_seasoning, seasoning_days

def parse_bom_master(file_bytes: bytes) -> dict:
    wb = _load_workbook(file_bytes)

    boms = []
    if "BOM" in wb.sheetnames:
        for row in _sheet_to_dicts(wb["BOM"]):
            if not row.get("product_name"):
                continue
            boms.append({
                "product_name": str(row["product_name"]),
                "version": str(row.get("version") or "1.0"),
                "is_custom": str(row.get("is_custom") or "").lower() in ("yes", "true", "1"),
                "customer_drawing_ref": str(row.get("customer_drawing_ref") or ""),
                "notes": str(row.get("notes") or ""),
            })

    bom_items = []
    if "BOM_Items" in wb.sheetnames:
        for row in _sheet_to_dicts(wb["BOM_Items"]):
            if not row.get("bom_product_name") or not row.get("material_name"):
                continue
            bom_items.append({
                "bom_product_name": str(row["bom_product_name"]),
                "bom_version": str(row.get("bom_version") or "1.0"),
                "material_name": str(row["material_name"]),
                "quantity": float(row.get("quantity") or 0),
                "unit": str(row.get("unit") or "CFT").upper(),
                "req_length_mm": float(row["req_length_mm"]) if row.get("req_length_mm") else None,
                "req_width_mm": float(row["req_width_mm"]) if row.get("req_width_mm") else None,
                "req_thickness_mm": float(row["req_thickness_mm"]) if row.get("req_thickness_mm") else None,
                "tolerance_pct": float(row.get("tolerance_pct") or 2.0),
            })

    bom_operations = []
    if "BOM_Operations" in wb.sheetnames:
        for row in _sheet_to_dicts(wb["BOM_Operations"]):
            if not row.get("bom_product_name") or not row.get("operation_name"):
                continue
            bom_operations.append({
                "bom_product_name": str(row["bom_product_name"]),
                "bom_version": str(row.get("bom_version") or "1.0"),
                "sequence": int(row.get("sequence") or 1),
                "operation_name": str(row["operation_name"]),
                "operation_type": str(row.get("operation_type") or "").upper(),
                "machine_type_required": str(row.get("machine_type_required") or ""),
                "worker_role_required": str(row.get("worker_role_required") or ""),
                "time_per_unit_hours": float(row.get("time_per_unit_hours") or 0),
                "is_seasoning": str(row.get("is_seasoning") or "").lower() in ("yes", "true", "1"),
                "seasoning_days": int(row["seasoning_days"]) if row.get("seasoning_days") else None,
            })

    return {"boms": boms, "bom_items": bom_items, "bom_operations": bom_operations}


# ── Inventory Snapshot ─────────────────────────────────────────────────────
# Expected columns: material_name, quantity_available, quantity_reserved,
#                   quantity_in_seasoning, unit, location

def parse_inventory_snapshot(file_bytes: bytes) -> list[dict]:
    wb = _load_workbook(file_bytes)
    ws = wb.active
    rows = _sheet_to_dicts(ws)
    result = []
    for i, row in enumerate(rows, 2):
        if not row.get("material_name"):
            raise HTTPException(400, f"Row {i}: material_name is required")
        result.append({
            "material_name": str(row["material_name"]),
            "quantity_available": float(row.get("quantity_available") or 0),
            "quantity_reserved": float(row.get("quantity_reserved") or 0),
            "quantity_in_seasoning": float(row.get("quantity_in_seasoning") or 0),
            "unit": str(row.get("unit") or "CFT").upper(),
            "location": str(row.get("location") or ""),
        })
    return result
