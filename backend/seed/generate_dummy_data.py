"""
Generate dummy Excel files for all import types.
Material naming: {SPECIES_CODE}-{LENGTH:04d}-{WIDTH:03d}-{THICKNESS:03d}-{HT|NT}
  e.g. TK-2400-150-025-HT  (Teak, 2400x150x25mm, heat treated)
Run: python seed/generate_dummy_data.py
"""
import os
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl import Workbook

OUT = os.path.join(os.path.dirname(__file__), "data")
os.makedirs(OUT, exist_ok=True)


def _hdr(ws, headers):
    ws.append(headers)
    for cell in ws[1]:
        cell.font = Font(bold=True)
        cell.fill = PatternFill("solid", fgColor="BDD7EE")
        cell.alignment = Alignment(horizontal="center")


def mc(sc, l, w, t, ht=False):
    """Material code: TK-2400-150-025-HT"""
    return f"{sc}-{l:04d}-{w:03d}-{t:03d}-{'HT' if ht else 'NT'}"


def gen_customers():
    wb = Workbook()
    ws = wb.active
    ws.title = "Customers"
    _hdr(ws, ["name", "gst_number", "email",
         "phone", "address", "contact_person"])
    for r in [
        ["Bharat Packaging Pvt Ltd", "27AABCB1234F1Z5", "purchase@bharatpack.com",
            "9820001111", "Plot 12, MIDC Bhosari, Pune 411026", "Ramesh Kulkarni"],
        ["Shree Exports Ltd", "29AADCS5678G1Z3", "ops@shreeexports.in",
            "9845002222", "No 45, Industrial Area, Bengaluru 560099", "Suresh Nair"],
        ["Agro Fresh Foods", "24AACCA9012H1Z1", "logistics@agrofresh.com",
            "9712003333", "GIDC Anand, Gujarat 388001", "Priya Shah"],
        ["National Timber Traders", "07AABCN3456J1Z8", "orders@ntt.co.in",
            "9810004444", "Kirti Nagar, New Delhi 110015", "Anil Verma"],
        ["Coastal Marine Exports", "32AABCC7890K1Z2", "cme@coastalmarine.in",
            "9447005555", "Willingdon Island, Kochi 682003", "Thomas Mathew"],
    ]:
        ws.append(r)
    wb.save(os.path.join(OUT, "customers.xlsx"))
    print("✓ customers.xlsx")


def gen_suppliers():
    wb = Workbook()
    ws = wb.active
    ws.title = "Suppliers"
    _hdr(ws, ["name", "gst_number", "email", "phone",
         "address", "contact_person", "is_preferred"])
    for r in [
        ["Sahyadri Timber Depot", "27AABCS1111A1Z9", "sales@sahyadritimber.com",
            "9823100001", "Sawantwadi, Maharashtra 416510", "Ganesh Sawant", "yes"],
        ["Western Wood Works", "27AABCW2222B1Z8", "info@westernwood.in",
            "9823100002", "Kolhapur, Maharashtra 416001", "Vijay Patil", "yes"],
        ["Karnataka Plywood House", "29AABCK3333C1Z7", "kph@kplywood.com",
            "9845100003", "Dandeli, Karnataka 581325", "Ravi Kumar", "no"],
        ["Himalayan Hardwoods", "05AABCH4444D1Z6", "sales@himalayanhw.in",
            "9412100004", "Haldwani, Uttarakhand 263139", "Deepak Joshi", "no"],
        ["Konkan Timber Mart", "27AABCK5555E1Z5", "ktm@konkantimber.com",
            "9823100005", "Ratnagiri, Maharashtra 415612", "Sunil Desai", "yes"],
    ]:
        ws.append(r)
    wb.save(os.path.join(OUT, "suppliers.xlsx"))
    print("✓ suppliers.xlsx")


def gen_materials():
    wb = Workbook()
    ws = wb.active
    ws.title = "Materials"
    _hdr(ws, ["name", "species", "grade", "unit", "material_type", "length_mm",
         "width_mm", "thickness_mm", "cost_per_unit", "heat_treated"])
    rows = [
        [mc("TK", 2400, 150, 25, True), "Teak", "A",
            "CFT", "TIMBER", 2400, 150, 25, 220, "yes"],
        [mc("TK", 2400, 150, 38, True), "Teak", "A",
            "CFT", "TIMBER", 2400, 150, 38, 230, "yes"],
        [mc("TK", 2400, 100, 50, True), "Teak", "A",
            "CFT", "TIMBER", 2400, 100, 50, 235, "yes"],
        [mc("SL", 2400, 75, 50, True),  "Sal", "A",
            "CFT", "TIMBER", 2400, 75, 50, 135, "yes"],
        [mc("SL", 2400, 50, 50, True),  "Sal", "A",
            "CFT", "TIMBER", 2400, 50, 50, 130, "yes"],
        [mc("SL", 1200, 75, 50, True),  "Sal", "A",
            "CFT", "TIMBER", 1200, 75, 50, 132, "yes"],
        [mc("EU", 1200, 150, 25, True), "Eucalyptus", "B",
            "CFT", "TIMBER", 1200, 150, 25, 90, "yes"],
        [mc("EU", 1000, 100, 25, True), "Eucalyptus", "B",
            "CFT", "TIMBER", 1000, 100, 25, 88, "yes"],
        [mc("TK", 2400, 300, 300, False), "Teak", "A",
            "CFT", "LOG", 2400, 300, 300, 180, "no"],
        [mc("TK", 2400, 250, 250, False), "Teak", "B",
            "CFT", "LOG", 2400, 250, 250, 140, "no"],
        [mc("SL", 2200, 280, 280, False), "Sal", "A",
            "CFT", "LOG", 2200, 280, 280, 120, "no"],
        [mc("PW", 2440, 1220, 12, False), "Plywood", "BWP",
            "SQFT", "PLYWOOD", 2440, 1220, 12, 85, "no"],
        [mc("PW", 2440, 1220, 18, False), "Plywood", "BWP",
            "SQFT", "PLYWOOD", 2440, 1220, 18, 110, "no"],
        [mc("PW", 2440, 1220, 6, False), "Plywood", "MR",
            "SQFT", "PLYWOOD", 2440, 1220, 6, 40, "no"],
    ]
    for r in rows:
        ws.append(r)
    wb.save(os.path.join(OUT, "materials.xlsx"))
    print("✓ materials.xlsx")


def gen_supplier_materials():
    wb = Workbook()
    ws = wb.active
    ws.title = "SupplierMaterials"
    _hdr(ws, ["supplier_name", "material_name", "unit_price",
         "lead_time_days", "min_order_qty", "heat_treatment_available"])
    rows = [
        ["Sahyadri Timber Depot",   mc(
            "TK", 2400, 150, 25, True),   225, 5, 5, "yes"],
        ["Sahyadri Timber Depot",   mc(
            "TK", 2400, 150, 38, True),   235, 5, 5, "yes"],
        ["Sahyadri Timber Depot",   mc(
            "TK", 2400, 100, 50, True),   238, 5, 5, "yes"],
        ["Sahyadri Timber Depot",   mc(
            "TK", 2400, 300, 300, False), 185, 7, 10, "yes"],
        ["Western Wood Works",      mc(
            "SL", 2400, 75, 50, True),    140, 5, 5, "yes"],
        ["Western Wood Works",      mc(
            "SL", 2400, 50, 50, True),    133, 5, 5, "yes"],
        ["Western Wood Works",      mc(
            "SL", 1200, 75, 50, True),    134, 5, 5, "yes"],
        ["Western Wood Works",      mc(
            "SL", 2200, 280, 280, False), 122, 7, 10, "no"],
        ["Karnataka Plywood House", mc(
            "PW", 2440, 1220, 12, False),  88, 14, 50, "no"],
        ["Karnataka Plywood House", mc(
            "PW", 2440, 1220, 18, False), 115, 14, 50, "no"],
        ["Karnataka Plywood House", mc(
            "PW", 2440, 1220, 6, False),   42, 14, 50, "no"],
        ["Himalayan Hardwoods",     mc(
            "EU", 1200, 150, 25, True),    92, 10, s 10, "yes"],
        ["Himalayan Hardwoods",     mc(
            "EU", 1000, 100, 25, True),    90, 10, 10, "yes"],
        ["Konkan Timber Mart",      mc(
            "TK", 2400, 300, 300, False), 178, 8, 10, "yes"],
        ["Konkan Timber Mart",      mc(
            "SL", 2200, 280, 280, False), 120, 8, 10, "no"],
    ]
    for r in rows:
        ws.append(r)
    wb.save(os.path.join(OUT, "supplier_materials.xlsx"))
    print("✓ supplier_materials.xlsx")


def gen_machines():
    wb = Workbook()
    ws = wb.active
    ws.title = "Machines"
    _hdr(ws, ["name", "machine_type", "capacity_hours_per_day", "notes"])
    for r in [
        ["Band Saw #1", "BAND_SAW", 9, "Primary log breakdown"],
        ["Band Saw #2", "BAND_SAW", 9, "Secondary resawing"],
        ["Circular Saw #1", "CIRCULAR_SAW", 9, "Cross-cutting station"],
        ["Planer #1", "PLANER", 9, "Surface planer 24 inch"],
        ["Thicknesser #1", "THICKNESSER", 9, "Auto thicknesser"],
        ["Nailing Machine #1", "NAILER", 9, "Pneumatic nailer"],
        ["Drill Press #1", "DRILL", 9, "Bench drill press"],
        ["Sanding Machine #1", "SANDER", 9, "Belt sander"],
    ]:
        ws.append(r)
    wb.save(os.path.join(OUT, "machines.xlsx"))
    print("✓ machines.xlsx")


def gen_worker_roles():
    wb = Workbook()
    ws = wb.active
    ws.title = "WorkerRoles"
    _hdr(ws, ["role_name", "count", "hours_per_day", "cost_per_hour"])
    for r in [
        ["Saw Operator", 4, 9, 120], ["Carpenter", 6,
                                      9, 110], ["Planer Operator", 2, 9, 115],
        ["Assembly Worker", 8, 9, 95], ["Quality Inspector", 2, 9, 130],
        ["Forklift Operator", 1, 9, 105], ["Supervisor", 2, 9, 180],
    ]:
        ws.append(r)
    wb.save(os.path.join(OUT, "worker_roles.xlsx"))
    print("✓ worker_roles.xlsx")


def gen_products():
    wb = Workbook()
    ws = wb.active
    ws.title = "Products"
    _hdr(ws, ["name", "product_type", "description",
         "base_price", "overhead_pct", "margin_pct"])
    for r in [
        ["Standard Export Crate 1200x800x800", "CRATE",
            "ISPM-15 export crate, teak frame", 4500, 15, 22],
        ["Heavy Duty Crate 1500x1000x1000", "CRATE",
            "Heavy duty crate for machinery, sal wood", 7200, 15, 22],
        ["Pallet 1200x1000 4-Way", "PALLET",
            "4-way entry pallet, eucalyptus, HT", 1800, 12, 20],
        ["Pallet 1200x800 2-Way", "PALLET",
            "2-way entry pallet, eucalyptus", 1400, 12, 20],
        ["Wooden Box 600x400x400", "BOX",
            "Closed wooden box, plywood sides, teak frame", 2200, 15, 22],
        ["Dunnage Batten 2400mm", "DUNNAGE",
            "Single dunnage batten, sal wood", 280, 10, 18],
    ]:
        ws.append(r)
    wb.save(os.path.join(OUT, "products.xlsx"))
    print("✓ products.xlsx")


def gen_boms():
    wb = Workbook()
    ws_bom = wb.active
    ws_bom.title = "BOM"
    _hdr(ws_bom, ["product_name", "version",
         "is_custom", "customer_drawing_ref", "notes"])
    for r in [
        ["Standard Export Crate 1200x800x800",
            "1.0", "no", "", "ISPM-15 compliant"],
        ["Heavy Duty Crate 1500x1000x1000", "1.0",
            "no", "", "For machinery up to 500kg"],
        ["Pallet 1200x1000 4-Way", "1.0", "no", "", "EUR-pallet equivalent, HT"],
        ["Pallet 1200x800 2-Way", "1.0", "no", "", "Standard 2-way entry"],
        ["Wooden Box 600x400x400", "1.0", "no", "", "Closed box with lid"],
        ["Dunnage Batten 2400mm", "1.0", "no", "", "Single batten"],
    ]:
        ws_bom.append(r)

    ws_items = wb.create_sheet("BOM_Items")
    _hdr(ws_items, ["bom_product_name", "bom_version", "material_name", "quantity", "unit",
                    "req_length_mm", "req_width_mm", "req_thickness_mm", "tolerance_pct"])
    for r in [
        ["Standard Export Crate 1200x800x800", "1.0", mc(
            "TK", 2400, 150, 25, True), 2.5, "CFT", 1200, 150, 25, 2.0],
        ["Standard Export Crate 1200x800x800", "1.0", mc(
            "SL", 2400, 75, 50, True),  1.2, "CFT", 800, 75, 50, 2.0],
        ["Standard Export Crate 1200x800x800", "1.0", mc(
            "PW", 2440, 1220, 12, False), 8.0, "SQFT", 1200, 800, 12, 1.5],
        ["Heavy Duty Crate 1500x1000x1000", "1.0", mc(
            "TK", 2400, 150, 38, True),    4.0, "CFT", 1500, 150, 38, 2.0],
        ["Heavy Duty Crate 1500x1000x1000", "1.0", mc(
            "SL", 2400, 75, 50, True),     2.0, "CFT", 1000, 75, 50, 2.0],
        ["Heavy Duty Crate 1500x1000x1000", "1.0", mc(
            "PW", 2440, 1220, 18, False), 12.0, "SQFT", 1500, 1000, 18, 1.5],
        ["Pallet 1200x1000 4-Way", "1.0",
            mc("EU", 1200, 150, 25, True),             1.8, "CFT", 1200, 150, 25, 3.0],
        ["Pallet 1200x1000 4-Way", "1.0",
            mc("SL", 1200, 75, 50, True),              0.9, "CFT", 1000, 75, 50, 3.0],
        ["Pallet 1200x800 2-Way", "1.0",
            mc("EU", 1000, 100, 25, True),              1.2, "CFT", 1200, 100, 25, 3.0],
        ["Pallet 1200x800 2-Way", "1.0",
            mc("SL", 2400, 50, 50, True),               0.6, "CFT", 800, 50, 50, 3.0],
        ["Wooden Box 600x400x400", "1.0", mc(
            "TK", 2400, 150, 25, True),             1.2, "CFT", 600, 150, 25, 2.0],
        ["Wooden Box 600x400x400", "1.0", mc(
            "PW", 2440, 1220, 12, False),           5.0, "SQFT", 600, 400, 12, 1.5],
        ["Dunnage Batten 2400mm", "1.0", mc(
            "SL", 2400, 50, 50, True),               0.5, "CFT", 2400, 50, 50, 2.0],
    ]:
        ws_items.append(r)

    ws_ops = wb.create_sheet("BOM_Operations")
    _hdr(ws_ops, ["bom_product_name", "bom_version", "sequence", "operation_name", "operation_type",
                  "machine_type_required", "worker_role_required", "time_per_unit_hours", "is_seasoning", "seasoning_days"])
    for r in [
        ["Standard Export Crate 1200x800x800", "1.0", 1, "Log Breakdown",
            "SAWING", "BAND_SAW", "Saw Operator", 0.5, "no", None],
        ["Standard Export Crate 1200x800x800", "1.0", 2,
            "Seasoning", "SEASONING", "", "", 0.0, "yes", 21],
        ["Standard Export Crate 1200x800x800", "1.0", 3, "Resawing to Size",
            "SAWING", "CIRCULAR_SAW", "Saw Operator", 0.3, "no", None],
        ["Standard Export Crate 1200x800x800", "1.0", 4, "Planing",
            "PLANING", "PLANER", "Planer Operator", 0.25, "no", None],
        ["Standard Export Crate 1200x800x800", "1.0", 5, "Assembly",
            "ASSEMBLY", "NAILER", "Carpenter", 1.0, "no", None],
        ["Standard Export Crate 1200x800x800", "1.0", 6, "Quality Check",
            "QC", "", "Quality Inspector", 0.2, "no", None],
        ["Heavy Duty Crate 1500x1000x1000", "1.0", 1, "Log Breakdown",
            "SAWING", "BAND_SAW", "Saw Operator", 0.75, "no", None],
        ["Heavy Duty Crate 1500x1000x1000", "1.0", 2,
            "Seasoning", "SEASONING", "", "", 0.0, "yes", 28],
        ["Heavy Duty Crate 1500x1000x1000", "1.0", 3, "Resawing to Size",
            "SAWING", "CIRCULAR_SAW", "Saw Operator", 0.5, "no", None],
        ["Heavy Duty Crate 1500x1000x1000", "1.0", 4, "Planing",
            "PLANING", "PLANER", "Planer Operator", 0.4, "no", None],
        ["Heavy Duty Crate 1500x1000x1000", "1.0", 5, "Assembly",
            "ASSEMBLY", "NAILER", "Carpenter", 1.5, "no", None],
        ["Heavy Duty Crate 1500x1000x1000", "1.0", 6, "Quality Check",
            "QC", "", "Quality Inspector", 0.3, "no", None],
        ["Pallet 1200x1000 4-Way", "1.0", 1, "Crosscutting", "SAWING",
            "CIRCULAR_SAW", "Saw Operator", 0.2, "no", None],
        ["Pallet 1200x1000 4-Way", "1.0", 2, "Heat Treatment",
            "SEASONING", "", "", 0.0, "yes", 3],
        ["Pallet 1200x1000 4-Way", "1.0", 3, "Nailing Assembly",
            "ASSEMBLY", "NAILER", "Assembly Worker", 0.5, "no", None],
        ["Pallet 1200x1000 4-Way", "1.0", 4, "Quality Check",
            "QC", "", "Quality Inspector", 0.1, "no", None],
        ["Pallet 1200x800 2-Way", "1.0", 1, "Crosscutting", "SAWING",
            "CIRCULAR_SAW", "Saw Operator", 0.15, "no", None],
        ["Pallet 1200x800 2-Way", "1.0", 2, "Heat Treatment",
            "SEASONING", "", "", 0.0, "yes", 3],
        ["Pallet 1200x800 2-Way", "1.0", 3, "Nailing Assembly",
            "ASSEMBLY", "NAILER", "Assembly Worker", 0.35, "no", None],
        ["Pallet 1200x800 2-Way", "1.0", 4, "Quality Check",
            "QC", "", "Quality Inspector", 0.1, "no", None],
        ["Wooden Box 600x400x400", "1.0", 1, "Crosscutting", "SAWING",
            "CIRCULAR_SAW", "Saw Operator", 0.2, "no", None],
        ["Wooden Box 600x400x400", "1.0", 2, "Planing", "PLANING",
            "PLANER", "Planer Operator", 0.15, "no", None],
        ["Wooden Box 600x400x400", "1.0", 3, "Assembly",
            "ASSEMBLY", "NAILER", "Carpenter", 0.75, "no", None],
        ["Wooden Box 600x400x400", "1.0", 4, "Quality Check",
            "QC", "", "Quality Inspector", 0.1, "no", None],
        ["Dunnage Batten 2400mm", "1.0", 1, "Crosscutting", "SAWING",
            "CIRCULAR_SAW", "Saw Operator", 0.05, "no", None],
        ["Dunnage Batten 2400mm", "1.0", 2, "Quality Check",
            "QC", "", "Quality Inspector", 0.02, "no", None],
    ]:
        ws_ops.append(r)

    wb.save(os.path.join(OUT, "boms.xlsx"))
    print("✓ boms.xlsx")


def gen_inventory():
    wb = Workbook()
    ws = wb.active
    ws.title = "Inventory"
    _hdr(ws, ["material_name", "quantity_available",
         "quantity_reserved", "quantity_in_seasoning", "unit", "location"])
    rows = [
        [mc("TK", 2400, 150, 25, True),   60.0,
            15.0, 0.0, "CFT", "Shed 1 - Rack A"],
        [mc("TK", 2400, 150, 38, True),   45.0,
            10.0, 0.0, "CFT", "Shed 1 - Rack B"],
        [mc("TK", 2400, 100, 50, True),   30.0,
            5.0, 0.0, "CFT", "Shed 1 - Rack C"],
        [mc("SL", 2400, 75, 50, True),    90.0,
            20.0, 0.0, "CFT", "Shed 1 - Rack D"],
        [mc("SL", 2400, 50, 50, True),    80.0,
            15.0, 0.0, "CFT", "Shed 1 - Rack E"],
        [mc("SL", 1200, 75, 50, True),    50.0,
            10.0, 0.0, "CFT", "Shed 1 - Rack F"],
        [mc("EU", 1200, 150, 25, True),   55.0,
            5.0, 0.0, "CFT", "Shed 2 - Rack A"],
        [mc("EU", 1000, 100, 25, True),   40.0,
            5.0, 0.0, "CFT", "Shed 2 - Rack B"],
        [mc("TK", 2400, 300, 300, False), 120.0,
            20.0, 30.0, "CFT", "Yard A - Bay 1"],
        [mc("SL", 2200, 280, 280, False), 200.0,
            30.0, 40.0, "CFT", "Yard B - Bay 1"],
        [mc("PW", 2440, 1220, 12, False), 300.0,
            50.0, 0.0, "SQFT", "Shed 2 - Rack C"],
        [mc("PW", 2440, 1220, 18, False), 200.0,
            30.0, 0.0, "SQFT", "Shed 2 - Rack D"],
        [mc("PW", 2440, 1220, 6, False), 150.0,
            20.0, 0.0, "SQFT", "Shed 2 - Rack E"],
    ]
    for r in rows:
        ws.append(r)
    wb.save(os.path.join(OUT, "inventory.xlsx"))
    print("✓ inventory.xlsx")


if __name__ == "__main__":
    gen_customers()
    gen_suppliers()
    gen_materials()
    gen_supplier_materials()
    gen_machines()
    gen_worker_roles()
    gen_products()
    gen_boms()
    gen_inventory()
    print(f"\nAll files written to: {OUT}")
