"""
Tally integration - dummy endpoints for MVP.
Replace with real TallyPrime XML API calls when Tally is available.
Each function mirrors what the real Tally XML response would look like.
"""
from datetime import date, timedelta


# ── Dummy data generators ──────────────────────────────────────────────────

def get_customers() -> list[dict]:
    """Tally: List of customer ledgers."""
    return [
        {
            "tally_id": "CUST001",
            "name": "ABC Exports Pvt Ltd",
            "gst_number": "29ABCDE1234F1Z5",
            "email": "purchase@abcexports.com",
            "phone": "9876543210",
            "address": "123 Industrial Area, Bangalore",
            "contact_person": "Ramesh Kumar",
        },
        {
            "tally_id": "CUST002",
            "name": "XYZ Logistics",
            "gst_number": "27XYZAB5678G2Z1",
            "email": "ops@xyzlogistics.in",
            "phone": "9123456780",
            "address": "45 Warehouse Road, Pune",
            "contact_person": "Priya Sharma",
        },
    ]


def get_suppliers() -> list[dict]:
    """Tally: List of supplier ledgers."""
    return [
        {
            "tally_id": "SUPP001",
            "name": "Timber Traders Co",
            "gst_number": "32TIMBR1234H1Z9",
            "email": "sales@timbertraders.com",
            "phone": "9988776655",
            "address": "Timber Yard, Kerala",
            "contact_person": "Suresh Nair",
            "is_preferred": True,
        },
        {
            "tally_id": "SUPP002",
            "name": "Wood World Suppliers",
            "gst_number": "33WOODW5678J2Z3",
            "email": "info@woodworld.in",
            "phone": "9876001234",
            "address": "Forest Road, Karnataka",
            "contact_person": "Anand Rao",
            "is_preferred": False,
        },
    ]


def get_open_purchase_orders() -> list[dict]:
    """Tally: Open purchase orders."""
    today = date.today()
    return [
        {
            "tally_po_number": "PO/2024/001",
            "supplier_tally_id": "SUPP001",
            "material_name": "Teak Logs",
            "quantity": 50.0,
            "unit": "CFT",
            "unit_price": 1200.0,
            "expected_delivery": str(today + timedelta(days=10)),
            "status": "OPEN",
        }
    ]


def get_sales_history() -> list[dict]:
    """Tally: Past sales invoices for context."""
    return [
        {
            "invoice_number": "INV/2024/001",
            "customer_tally_id": "CUST001",
            "date": "2024-01-15",
            "total_amount": 125000.0,
            "items": [{"product": "Euro Pallet 1200x800", "qty": 100, "rate": 1250.0}],
        }
    ]


def sync_tally_data() -> dict:
    """
    Entry point for Tally sync.
    Returns structured data for all relevant entities.
    Replace internals with real TallyPrime XML API calls.

    Real implementation would:
    1. POST XML request to http://<tally-host>:9000
    2. Parse XML response using TDL report definitions
    3. Map to our schema
    """
    return {
        "customers": get_customers(),
        "suppliers": get_suppliers(),
        "open_purchase_orders": get_open_purchase_orders(),
        "sales_history": get_sales_history(),
        "synced_at": str(date.today()),
        "source": "DUMMY",  # Change to "TALLY" when real integration is live
    }
