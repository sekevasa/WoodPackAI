"""
WoodPack AI - API Integration Test Script
==========================================
Tests all REST endpoints against a running server.

Prerequisites:
  1. Set DEBUG=True in .env
  2. Run: uvicorn app.main:app --reload
  3. Run: python test_api.py

The script uses the /api/auth/dev-token endpoint (only available when DEBUG=True)
to get a JWT without going through Google OAuth.
"""
import httpx
import json
import sys
import io
import openpyxl
from datetime import date, timedelta

BASE_URL = "http://localhost:8000"
TOKEN = None
HEADERS = {}

# ── IDs collected during test run ─────────────────────────────────────────
IDS = {
    "customer_id": None,
    "supplier_id": None,
    "material_id": None,
    "machine_id": None,
    "worker_role_id": None,
    "product_id": None,
    "bom_id": None,
    "inventory_id": None,
    "seasoning_batch_id": None,
    "sales_order_id": None,
    "production_job_id": None,
    "purchase_order_id": None,
    "thread_id": None,
    "approval_id": None,
    "draft_id": None,
}

PASS = 0
FAIL = 0


def _ok(label: str, resp: httpx.Response, expected_status: int = 200):
    global PASS, FAIL
    if resp.status_code == expected_status:
        print(f"  ✓  {label} [{resp.status_code}]")
        PASS += 1
        return True
    else:
        print(f"  ✗  {label} [{resp.status_code}] → {resp.text[:200]}")
        FAIL += 1
        return False


def _json(resp: httpx.Response):
    try:
        return resp.json()
    except Exception:
        return {}


# ── Excel helpers ──────────────────────────────────────────────────────────

def _make_excel(headers: list[str], rows: list[list]) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(headers)
    for row in rows:
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _make_bom_excel(product_name: str, material_name: str) -> bytes:
    wb = openpyxl.Workbook()

    ws_bom = wb.active
    ws_bom.title = "BOM"
    ws_bom.append(["product_name", "version", "is_custom",
                  "customer_drawing_ref", "notes"])
    ws_bom.append([product_name, "1.0", "no", "", "Test BOM"])

    ws_items = wb.create_sheet("BOM_Items")
    ws_items.append([
        "bom_product_name", "bom_version", "material_name",
        "quantity", "unit", "req_length_mm", "req_width_mm", "req_thickness_mm", "tolerance_pct",
    ])
    ws_items.append([product_name, "1.0", material_name,
                    2.5, "CFT", 1200, 100, 75, 2.0])

    ws_ops = wb.create_sheet("BOM_Operations")
    ws_ops.append([
        "bom_product_name", "bom_version", "sequence", "operation_name",
        "operation_type", "machine_type_required", "worker_role_required",
        "time_per_unit_hours", "is_seasoning", "seasoning_days",
    ])
    ws_ops.append([product_name, "1.0", 1, "Cutting",
                  "CUTTING", "SAW", "Carpenter", 0.5, "no", ""])
    ws_ops.append([product_name, "1.0", 2, "Seasoning",
                  "SEASONING", "", "", 0, "yes", 14])
    ws_ops.append([product_name, "1.0", 3, "Assembly",
                  "ASSEMBLY", "", "Carpenter", 1.0, "no", ""])

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# ── Test sections ──────────────────────────────────────────────────────────

def test_health(client: httpx.Client):
    print("\n── Health ──────────────────────────────────────────────────────")
    resp = client.get(f"{BASE_URL}/api/health")
    _ok("GET /api/health", resp)


def test_auth(client: httpx.Client):
    global TOKEN, HEADERS
    print("\n── Auth ────────────────────────────────────────────────────────")

    resp = client.post(f"{BASE_URL}/api/auth/dev-token")
    if not _ok("POST /api/auth/dev-token", resp):
        print("  !! Cannot continue without a token. Is DEBUG=True in .env?")
        sys.exit(1)

    TOKEN = _json(resp)["access_token"]
    HEADERS = {"Authorization": f"Bearer {TOKEN}"}

    resp = client.get(f"{BASE_URL}/api/auth/me", headers=HEADERS)
    _ok("GET /api/auth/me", resp)


def test_masters(client: httpx.Client):
    print("\n── Masters ─────────────────────────────────────────────────────")

    # Customer
    resp = client.post(f"{BASE_URL}/api/masters/customers", headers=HEADERS, json={
        "name": "Test Customer Ltd",
        "gst_number": "29TESTC1234F1Z5",
        "email": "test@customer.com",
        "phone": "9876543210",
        "address": "123 Test Street, Bangalore",
        "contact_person": "Test Person",
    })
    if _ok("POST /api/masters/customers", resp, 200):
        IDS["customer_id"] = _json(resp).get("id")

    resp = client.get(f"{BASE_URL}/api/masters/customers", headers=HEADERS)
    _ok("GET /api/masters/customers", resp)

    if IDS["customer_id"]:
        resp = client.get(
            f"{BASE_URL}/api/masters/customers/{IDS['customer_id']}", headers=HEADERS)
        _ok("GET /api/masters/customers/:id", resp)

    # Supplier
    resp = client.post(f"{BASE_URL}/api/masters/suppliers", headers=HEADERS, json={
        "name": "Test Timber Supplier",
        "gst_number": "32TESTS1234H1Z9",
        "email": "sales@testtimber.com",
        "phone": "9988776655",
        "address": "Timber Yard, Kerala",
        "contact_person": "Suresh Test",
        "is_preferred": True,
    })
    if _ok("POST /api/masters/suppliers", resp, 200):
        IDS["supplier_id"] = _json(resp).get("id")

    resp = client.get(f"{BASE_URL}/api/masters/suppliers", headers=HEADERS)
    _ok("GET /api/masters/suppliers", resp)

    # Material
    resp = client.post(f"{BASE_URL}/api/masters/materials", headers=HEADERS, json={
        "name": "Teak Timber Test",
        "species": "Teak",
        "grade": "A",
        "unit": "CFT",
        "material_type": "TIMBER",
        "length_mm": 3000.0,
        "width_mm": 300.0,
        "thickness_mm": 100.0,
        "cost_per_unit": 1200.0,
    })
    if _ok("POST /api/masters/materials", resp, 200):
        IDS["material_id"] = _json(resp).get("id")

    resp = client.get(f"{BASE_URL}/api/masters/materials", headers=HEADERS)
    _ok("GET /api/masters/materials", resp)

    # Machine
    resp = client.post(f"{BASE_URL}/api/masters/machines", headers=HEADERS, json={
        "name": "Band Saw 1",
        "machine_type": "SAW",
        "capacity_hours_per_day": 8.0,
        "notes": "Primary cutting machine",
    })
    if _ok("POST /api/masters/machines", resp, 200):
        IDS["machine_id"] = _json(resp).get("id")

    resp = client.get(f"{BASE_URL}/api/masters/machines", headers=HEADERS)
    _ok("GET /api/masters/machines", resp)

    # Worker Role
    resp = client.post(f"{BASE_URL}/api/masters/worker-roles", headers=HEADERS, json={
        "role_name": "Carpenter",
        "count": 5,
        "hours_per_day": 9.0,
        "cost_per_hour": 150.0,
    })
    if _ok("POST /api/masters/worker-roles", resp, 200):
        IDS["worker_role_id"] = _json(resp).get("id")

    resp = client.get(f"{BASE_URL}/api/masters/worker-roles", headers=HEADERS)
    _ok("GET /api/masters/worker-roles", resp)

    # Product
    resp = client.post(f"{BASE_URL}/api/masters/products", headers=HEADERS, json={
        "name": "Euro Pallet 1200x800",
        "product_type": "PALLET",
        "description": "Standard Euro pallet",
        "base_price": 0.0,
        "overhead_pct": 15.0,
        "margin_pct": 20.0,
    })
    if _ok("POST /api/masters/products", resp, 200):
        IDS["product_id"] = _json(resp).get("id")

    resp = client.get(f"{BASE_URL}/api/masters/products", headers=HEADERS)
    _ok("GET /api/masters/products", resp)

    # BOMs
    resp = client.get(f"{BASE_URL}/api/masters/boms", headers=HEADERS)
    _ok("GET /api/masters/boms", resp)


def test_imports(client: httpx.Client):
    print("\n── Imports ─────────────────────────────────────────────────────")

    # Excel: customers
    excel = _make_excel(
        ["name", "gst_number", "email", "phone", "address", "contact_person"],
        [["Excel Customer 1", "29EXCEL1234F1Z5", "excel@cust.com",
            "9000000001", "Excel Street", "Excel Person"]],
    )
    resp = client.post(
        f"{BASE_URL}/api/imports/excel/customers",
        headers=HEADERS,
        files={"file": ("customers.xlsx", excel,
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    _ok("POST /api/imports/excel/customers", resp)

    # Excel: suppliers
    excel = _make_excel(
        ["name", "gst_number", "email", "phone",
            "address", "contact_person", "is_preferred"],
        [["Excel Supplier 1", "32EXCEL1234H1Z9", "excel@supp.com",
            "9000000002", "Supplier Road", "Supp Person", "yes"]],
    )
    resp = client.post(
        f"{BASE_URL}/api/imports/excel/suppliers",
        headers=HEADERS,
        files={"file": ("suppliers.xlsx", excel,
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    _ok("POST /api/imports/excel/suppliers", resp)

    # Excel: materials
    excel = _make_excel(
        ["name", "species", "grade", "unit", "material_type",
            "length_mm", "width_mm", "thickness_mm", "cost_per_unit"],
        [["Pine Timber Test", "Pine", "B", "CFT", "TIMBER", 2400, 250, 75, 800]],
    )
    resp = client.post(
        f"{BASE_URL}/api/imports/excel/materials",
        headers=HEADERS,
        files={"file": ("materials.xlsx", excel,
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    _ok("POST /api/imports/excel/materials", resp)

    # Excel: machines
    excel = _make_excel(
        ["name", "machine_type", "capacity_hours_per_day", "notes"],
        [["Planer 1", "PLANER", 8, "Surface planer"]],
    )
    resp = client.post(
        f"{BASE_URL}/api/imports/excel/machines",
        headers=HEADERS,
        files={"file": ("machines.xlsx", excel,
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    _ok("POST /api/imports/excel/machines", resp)

    # Excel: worker-roles
    excel = _make_excel(
        ["role_name", "count", "hours_per_day", "cost_per_hour"],
        [["Helper", 10, 9, 100]],
    )
    resp = client.post(
        f"{BASE_URL}/api/imports/excel/worker-roles",
        headers=HEADERS,
        files={"file": ("worker_roles.xlsx", excel,
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    _ok("POST /api/imports/excel/worker-roles", resp)

    # Excel: products
    excel = _make_excel(
        ["name", "product_type", "description",
            "base_price", "overhead_pct", "margin_pct"],
        [["Heavy Duty Crate", "CRATE", "Industrial crate", 0, 15, 20]],
    )
    resp = client.post(
        f"{BASE_URL}/api/imports/excel/products",
        headers=HEADERS,
        files={"file": ("products.xlsx", excel,
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    _ok("POST /api/imports/excel/products", resp)

    # Excel: BOMs (requires product and material to exist)
    if IDS["product_id"] and IDS["material_id"]:
        bom_excel = _make_bom_excel("Euro Pallet 1200x800", "Teak Timber Test")
        resp = client.post(
            f"{BASE_URL}/api/imports/excel/boms",
            headers=HEADERS,
            files={"file": (
                "boms.xlsx", bom_excel, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        if _ok("POST /api/imports/excel/boms", resp):
            data = _json(resp)
            print(
                f"     boms={data.get('boms')}, items={data.get('bom_items')}, ops={data.get('bom_operations')}")
            # Fetch BOM id for later
            boms_resp = client.get(
                f"{BASE_URL}/api/masters/boms", headers=HEADERS)
            boms = _json(boms_resp)
            if boms:
                IDS["bom_id"] = boms[0].get("id")
    else:
        print("  ⚠  Skipping BOM import (no product/material IDs)")

    # Excel: inventory
    excel = _make_excel(
        ["material_name", "quantity_available", "quantity_reserved",
            "quantity_in_seasoning", "unit", "location"],
        [["Teak Timber Test", 500, 50, 0, "CFT", "Yard A"]],
    )
    resp = client.post(
        f"{BASE_URL}/api/imports/excel/inventory",
        headers=HEADERS,
        files={"file": ("inventory.xlsx", excel,
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    _ok("POST /api/imports/excel/inventory", resp)

    # Tally preview
    resp = client.get(f"{BASE_URL}/api/imports/tally/preview", headers=HEADERS)
    _ok("GET /api/imports/tally/preview", resp)

    # Tally sync
    resp = client.post(f"{BASE_URL}/api/imports/tally/sync", headers=HEADERS)
    _ok("POST /api/imports/tally/sync", resp)


def test_inventory(client: httpx.Client):
    print("\n── Inventory ───────────────────────────────────────────────────")

    resp = client.get(f"{BASE_URL}/api/inventory/", headers=HEADERS)
    _ok("GET /api/inventory/", resp)

    resp = client.get(f"{BASE_URL}/api/inventory/seasoning", headers=HEADERS)
    _ok("GET /api/inventory/seasoning", resp)

    if IDS["material_id"]:
        today = date.today()
        resp = client.post(f"{BASE_URL}/api/inventory/seasoning", headers=HEADERS, json={
            "batch_name": "Batch-Test-001",
            "material_id": IDS["material_id"],
            "quantity": 20.0,
            "unit": "CFT",
            "start_date": str(today),
            "seasoning_days": 14,
            "notes": "Test seasoning batch",
        })
        if _ok("POST /api/inventory/seasoning", resp, 200):
            IDS["seasoning_batch_id"] = _json(resp).get("id")

    if IDS["seasoning_batch_id"]:
        resp = client.patch(
            f"{BASE_URL}/api/inventory/seasoning/{IDS['seasoning_batch_id']}/complete",
            headers=HEADERS,
        )
        _ok("PATCH /api/inventory/seasoning/:id/complete", resp)
    else:
        print("  ⚠  Skipping seasoning complete (no batch ID)")


def test_orders(client: httpx.Client):
    print("\n── Orders ──────────────────────────────────────────────────────")

    resp = client.get(f"{BASE_URL}/api/orders/sales", headers=HEADERS)
    _ok("GET /api/orders/sales", resp)

    resp = client.get(f"{BASE_URL}/api/orders/production", headers=HEADERS)
    _ok("GET /api/orders/production", resp)

    resp = client.get(f"{BASE_URL}/api/orders/purchase", headers=HEADERS)
    _ok("GET /api/orders/purchase", resp)

    # Collect IDs from existing data
    sales = _json(client.get(f"{BASE_URL}/api/orders/sales", headers=HEADERS))
    if sales:
        IDS["sales_order_id"] = sales[0].get(
            "id") if isinstance(sales, list) else None

    if IDS["sales_order_id"]:
        resp = client.get(
            f"{BASE_URL}/api/orders/sales/{IDS['sales_order_id']}", headers=HEADERS)
        _ok("GET /api/orders/sales/:id", resp)

        resp = client.patch(
            f"{BASE_URL}/api/orders/sales/{IDS['sales_order_id']}/status",
            headers=HEADERS,
            params={"status": "QUOTED"},
        )
        _ok("PATCH /api/orders/sales/:id/status", resp)
    else:
        print("  ⚠  No sales orders yet (run agent inquiry first)")

    prod_jobs = _json(client.get(
        f"{BASE_URL}/api/orders/production", headers=HEADERS))
    if prod_jobs:
        IDS["production_job_id"] = prod_jobs[0].get(
            "id") if isinstance(prod_jobs, list) else None

    if IDS["production_job_id"]:
        resp = client.get(
            f"{BASE_URL}/api/orders/production/{IDS['production_job_id']}", headers=HEADERS)
        _ok("GET /api/orders/production/:id", resp)

    purchase_orders = _json(client.get(
        f"{BASE_URL}/api/orders/purchase", headers=HEADERS))
    if purchase_orders:
        IDS["purchase_order_id"] = purchase_orders[0].get(
            "id") if isinstance(purchase_orders, list) else None

    if IDS["purchase_order_id"]:
        resp = client.get(
            f"{BASE_URL}/api/orders/purchase/{IDS['purchase_order_id']}", headers=HEADERS)
        _ok("GET /api/orders/purchase/:id", resp)


def test_agents(client: httpx.Client):
    print("\n── Agents ──────────────────────────────────────────────────────")

    resp = client.get(f"{BASE_URL}/api/agents/threads", headers=HEADERS)
    _ok("GET /api/agents/threads", resp)

    resp = client.get(f"{BASE_URL}/api/agents/approvals", headers=HEADERS)
    _ok("GET /api/agents/approvals", resp)

    resp = client.get(f"{BASE_URL}/api/agents/drafts", headers=HEADERS)
    _ok("GET /api/agents/drafts", resp)

    # Trigger sales inquiry (requires product + bom to exist)
    if IDS["product_id"] and IDS["bom_id"]:
        print("  → Triggering sales inquiry (this calls LLM — may take 10-30s)...")
        resp = client.post(
            f"{BASE_URL}/api/agents/sales/inquiry",
            headers=HEADERS,
            json={
                "inquiry_text": "We need 50 Euro pallets 1200x800 for export. Heat treatment required. Delivery needed in 30 days.",
                "customer_name": "Test Customer Ltd",
                "customer_email": "test@customer.com",
                "order_items": [
                    {
                        "product_id": IDS["product_id"],
                        "bom_id": IDS["bom_id"],
                        "quantity": 50,
                    }
                ],
                "requested_delivery_date": str(date.today() + timedelta(days=30)),
            },
            timeout=120.0,
        )
        if _ok("POST /api/agents/sales/inquiry", resp):
            data = _json(resp)
            IDS["thread_id"] = data.get("thread_id")
            print(f"     thread_id={IDS['thread_id']}, feasible={data.get('feasible')}, "
                  f"pending_approvals={data.get('pending_approvals')}")
    else:
        print("  ⚠  Skipping sales inquiry (no product/bom IDs — run imports first)")

    # Thread detail
    if IDS["thread_id"]:
        resp = client.get(
            f"{BASE_URL}/api/agents/threads/{IDS['thread_id']}", headers=HEADERS)
        _ok("GET /api/agents/threads/:id", resp)

    # Approvals
    approvals_resp = client.get(
        f"{BASE_URL}/api/agents/approvals", headers=HEADERS)
    approvals = _json(approvals_resp)
    if approvals:
        IDS["approval_id"] = approvals[0].get("id")

    if IDS["approval_id"]:
        resp = client.post(
            f"{BASE_URL}/api/agents/approvals/{IDS['approval_id']}/action",
            headers=HEADERS,
            json={"status": "APPROVED",
                  "review_notes": "Looks good, approved by test"},
        )
        _ok("POST /api/agents/approvals/:id/action", resp)

    # Drafts
    drafts_resp = client.get(f"{BASE_URL}/api/agents/drafts", headers=HEADERS)
    drafts = _json(drafts_resp)
    if drafts:
        IDS["draft_id"] = drafts[0].get("id")
        print(
            f"  ℹ  Draft found: to={drafts[0].get('to_email')}, subject={drafts[0].get('subject', '')[:50]}")

    # Note: push to Gmail skipped (requires real OAuth token)
    print("  ⚠  Skipping push-to-Gmail (requires real Google OAuth token)")


def test_error_cases(client: httpx.Client):
    print("\n── Error Cases ─────────────────────────────────────────────────")

    # 401 without token
    resp = client.get(f"{BASE_URL}/api/masters/customers")
    _ok("GET /api/masters/customers (no auth) → 403", resp, 403)

    # 404 not found
    resp = client.get(
        f"{BASE_URL}/api/masters/customers/nonexistent-id", headers=HEADERS)
    _ok("GET /api/masters/customers/nonexistent-id → 404", resp, 404)

    # 404 thread not found
    resp = client.get(
        f"{BASE_URL}/api/agents/threads/nonexistent-id", headers=HEADERS)
    _ok("GET /api/agents/threads/nonexistent-id → 404", resp, 404)

    # 404 approval not found
    resp = client.post(
        f"{BASE_URL}/api/agents/approvals/nonexistent-id/action",
        headers=HEADERS,
        json={"status": "APPROVED"},
    )
    _ok("POST /api/agents/approvals/nonexistent-id/action → 404", resp, 404)


# ── Main ───────────────────────────────────────────────────────────────────

def main():
    print("=" * 60)
    print("  WoodPack AI — API Test Suite")
    print("=" * 60)

    with httpx.Client(timeout=30.0) as client:
        # Check server is up
        try:
            client.get(f"{BASE_URL}/api/health")
        except httpx.ConnectError:
            print(f"\n✗ Cannot connect to {BASE_URL}")
            print("  Start the server first: uvicorn app.main:app --reload")
            sys.exit(1)

        test_health(client)
        test_auth(client)
        test_masters(client)
        test_imports(client)
        test_inventory(client)
        test_orders(client)
        test_agents(client)
        test_pipeline(client)
        test_production_planning(client)
        test_error_cases(client)

    print("\n" + "=" * 60)
    print(f"  Results: {PASS} passed, {FAIL} failed")
    print("=" * 60)

    if FAIL > 0:
        sys.exit(1)


if __name__ == "__main__":
    main()


def test_pipeline(client: httpx.Client):
    print("\n── Pipeline & Runway ───────────────────────────────────────────")

    resp = client.get(f"{BASE_URL}/api/pipeline/orders", headers=HEADERS)
    if _ok("GET /api/pipeline/orders", resp):
        data = _json(resp)
        print(f"     total_orders={data.get('total_orders')}, "
              f"fully_covered={data.get('fully_covered_orders')}")

    resp = client.get(
        f"{BASE_URL}/api/pipeline/inventory-runway", headers=HEADERS)
    if _ok("GET /api/pipeline/inventory-runway", resp):
        data = _json(resp)
        summary = data.get("summary", {})
        print(f"     orders={summary.get('total_orders')}, "
              f"covered={summary.get('fully_covered')}, "
              f"at_risk={summary.get('partially_covered')}")
        for mat in data.get("material_runway", [])[:3]:
            print(f"     {mat['material']}: free={mat['qty_free']} {mat['unit']}, "
                  f"last_supported={mat['last_supported_order']}, "
                  f"first_shortfall={mat['first_shortfall_order']}")

    resp = client.get(
        f"{BASE_URL}/api/pipeline/inventory-days", headers=HEADERS)
    if _ok("GET /api/pipeline/inventory-days", resp):
        data = _json(resp)
        for mat in data.get("materials", [])[:3]:
            days = mat.get("days_of_stock_current")
            print(f"     {mat['material']}: {days} days [{mat['status']}]")

    resp = client.get(f"{BASE_URL}/api/pipeline/summary", headers=HEADERS)
    if _ok("GET /api/pipeline/summary", resp):
        data = _json(resp)
        print(f"     pipeline_value=₹{data.get('pipeline_value_inr')}, "
              f"active_orders={data.get('total_active_orders')}, "
              f"first_at_risk={data.get('first_order_at_risk')}")

    # With custom status filter
    resp = client.get(
        f"{BASE_URL}/api/pipeline/orders",
        headers=HEADERS,
        params={"include_statuses": "CONFIRMED,IN_PRODUCTION"},
    )
    _ok("GET /api/pipeline/orders?include_statuses=CONFIRMED,IN_PRODUCTION", resp)


def test_production_planning(client: httpx.Client):
    print("\n── Production Planning ─────────────────────────────────────────")

    # Ad-hoc cutting stock solve
    resp = client.post(
        f"{BASE_URL}/api/production-planning/cutting-stock/solve",
        headers=HEADERS,
        json={
            "pieces": [
                {
                    "piece_id": "stringer_1200x100",
                    "material_name": "Teak Timber Test",
                    "length_mm": 1200,
                    "width_mm": 100,
                    "thickness_mm": 75,
                    "quantity": 6,
                    "tolerance_pct": 2.0,
                },
                {
                    "piece_id": "deck_board_1200x145",
                    "material_name": "Teak Timber Test",
                    "length_mm": 1200,
                    "width_mm": 145,
                    "thickness_mm": 22,
                    "quantity": 11,
                    "tolerance_pct": 2.0,
                },
            ],
            "stock": {
                "material_name": "Teak Timber Test",
                "length_mm": 3000,
                "width_mm": 300,
                "thickness_mm": 100,
                "available_qty": 50,
                "unit": "CFT",
            },
            "kerf_mm": 3.0,
        },
    )
    if _ok("POST /api/production-planning/cutting-stock/solve", resp):
        data = _json(resp)
        print(f"     boards_used={data.get('boards_used')}, waste={data.get('waste_pct')}%, "
              f"stock_cft={data.get('total_stock_cft')}, feasible={data.get('feasible')}")
        layouts = data.get("board_layouts", [])
        if layouts:
            print(
                f"     Board 1 utilisation: {layouts[0].get('utilisation_pct')}%")

    # BOM-based cutting stock (requires BOM in DB)
    if IDS["bom_id"]:
        resp = client.post(
            f"{BASE_URL}/api/production-planning/cutting-stock/bom",
            headers=HEADERS,
            json={"bom_id": IDS["bom_id"], "quantity": 50, "kerf_mm": 3.0},
        )
        if _ok("POST /api/production-planning/cutting-stock/bom", resp):
            data = _json(resp)
            print(f"     feasible={data.get('feasible')}, "
                  f"procurement_needed={len(data.get('procurement_needed', []))}")
    else:
        print("  ⚠  Skipping BOM cutting stock (no bom_id)")

    # Schedule jobs
    if IDS["bom_id"]:
        resp = client.post(
            f"{BASE_URL}/api/production-planning/schedule",
            headers=HEADERS,
            json={
                "jobs": [
                    {
                        "job_id": "test-job-1",
                        "bom_id": IDS["bom_id"],
                        "product_id": IDS.get("product_id", ""),
                        "quantity": 50,
                        "priority": 0,
                    }
                ],
                "start_date": str(date.today()),
            },
        )
        if _ok("POST /api/production-planning/schedule", resp):
            data = _json(resp)
            jobs = data.get("jobs", [])
            if jobs:
                j = jobs[0]
                print(f"     Job: {j.get('planned_start')} → {j.get('planned_end')} "
                      f"({j.get('total_calendar_days')} days, {len(j.get('steps', []))} steps)")
    else:
        print("  ⚠  Skipping schedule (no bom_id)")

    # Full plan for sales order
    if IDS["sales_order_id"]:
        resp = client.post(
            f"{BASE_URL}/api/production-planning/full-plan",
            headers=HEADERS,
            json={"sales_order_id": IDS["sales_order_id"]},
            timeout=30.0,
        )
        if _ok("POST /api/production-planning/full-plan", resp):
            data = _json(resp)
            print(f"     feasible={data.get('feasible')}, "
                  f"delivery={data.get('estimated_delivery_date')}, "
                  f"procurement={len(data.get('procurement_needed', []))}")
    else:
        print("  ⚠  Skipping full-plan (no sales_order_id — run agent inquiry first)")
