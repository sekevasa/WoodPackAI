"""
Seed dummy sales orders with line items into a running WoodPack AI backend.
Uses direct DB insert via SQLAlchemy (same pattern as the app).

Run inside the container:
    python seed/seed_orders.py
"""
from app.models.base_model import gen_uuid
from app.models.orders import SalesOrder, SalesOrderItem
from app.models.master import Customer, Product, BOM
from app.core.database import AsyncSessionLocal
from sqlalchemy import select
import asyncio
import datetime
import sys
import os

# Make sure app is importable
sys.path.insert(0, "/app")


ORDERS = [
    {
        "order_number": "SO-2026-001",
        "customer_name": "Bharat Packaging Pvt Ltd",
        "status": "CONFIRMED",
        "priority": 1,
        "inquiry_date": datetime.date(2026, 3, 1),
        "quoted_date": datetime.date(2026, 3, 3),
        "requested_delivery_date": datetime.date(2026, 4, 5),
        "committed_delivery_date": datetime.date(2026, 4, 10),
        "material_cost": 28000,
        "labor_cost": 8500,
        "overhead_cost": 5475,
        "margin_amount": 9395,
        "total_quoted_price": 51370,
        "notes": "ISPM-15 certification required. Heat treatment stamp on all pieces.",
        "items": [
            {"product_name": "Standard Export Crate 1200x800x800", "quantity": 10},
            {"product_name": "Pallet 1200x1000 4-Way",             "quantity": 20},
        ],
    },
    {
        "order_number": "SO-2026-002",
        "customer_name": "Shree Exports Ltd",
        "status": "IN_PRODUCTION",
        "priority": 0,
        "inquiry_date": datetime.date(2026, 2, 20),
        "quoted_date": datetime.date(2026, 2, 22),
        "requested_delivery_date": datetime.date(2026, 3, 28),
        "committed_delivery_date": datetime.date(2026, 3, 30),
        "material_cost": 42000,
        "labor_cost": 12000,
        "overhead_cost": 8100,
        "margin_amount": 13860,
        "total_quoted_price": 75960,
        "notes": "Urgent — machinery export to Germany. All crates must pass phytosanitary inspection.",
        "items": [
            {"product_name": "Heavy Duty Crate 1500x1000x1000", "quantity": 8},
            {"product_name": "Dunnage Batten 2400mm",           "quantity": 50},
        ],
    },
    {
        "order_number": "SO-2026-003",
        "customer_name": "Agro Fresh Foods",
        "status": "QUOTED",
        "priority": 3,
        "inquiry_date": datetime.date(2026, 3, 10),
        "quoted_date": datetime.date(2026, 3, 12),
        "requested_delivery_date": datetime.date(2026, 4, 20),
        "committed_delivery_date": None,
        "material_cost": 18000,
        "labor_cost": 5500,
        "overhead_cost": 3525,
        "margin_amount": 6045,
        "total_quoted_price": 33070,
        "notes": "Food-grade packaging. No chemical treatment. Smooth finish required.",
        "items": [
            {"product_name": "Wooden Box 600x400x400",  "quantity": 15},
            {"product_name": "Pallet 1200x800 2-Way",   "quantity": 30},
        ],
    },
    {
        "order_number": "SO-2026-004",
        "customer_name": "National Timber Traders",
        "status": "CONFIRMED",
        "priority": 2,
        "inquiry_date": datetime.date(2026, 3, 5),
        "quoted_date": datetime.date(2026, 3, 7),
        "requested_delivery_date": datetime.date(2026, 4, 15),
        "committed_delivery_date": datetime.date(2026, 4, 18),
        "material_cost": 12000,
        "labor_cost": 3800,
        "overhead_cost": 2370,
        "margin_amount": 4034,
        "total_quoted_price": 22204,
        "notes": "Repeat order. Standard specs apply.",
        "items": [
            {"product_name": "Pallet 1200x1000 4-Way", "quantity": 40},
            {"product_name": "Dunnage Batten 2400mm",  "quantity": 80},
        ],
    },
    {
        "order_number": "SO-2026-005",
        "customer_name": "Coastal Marine Exports",
        "status": "NEGOTIATION",
        "priority": 4,
        "inquiry_date": datetime.date(2026, 3, 15),
        "quoted_date": datetime.date(2026, 3, 17),
        "requested_delivery_date": datetime.date(2026, 5, 1),
        "committed_delivery_date": None,
        "material_cost": 35000,
        "labor_cost": 10500,
        "overhead_cost": 6825,
        "margin_amount": 11693,
        "total_quoted_price": 64018,
        "notes": "Marine export — moisture-resistant treatment preferred. Awaiting customer confirmation on specs.",
        "items": [
            {"product_name": "Standard Export Crate 1200x800x800", "quantity": 12},
            {"product_name": "Heavy Duty Crate 1500x1000x1000",    "quantity": 5},
            {"product_name": "Pallet 1200x800 2-Way",              "quantity": 25},
        ],
    },
]


async def seed():
    async with AsyncSessionLocal() as db:
        # Build lookup maps
        customers = {c.name: c for c in (await db.execute(select(Customer))).scalars().all()}
        products = {p.name: p for p in (await db.execute(select(Product))).scalars().all()}
        boms = {b.product_id: b for b in (await db.execute(select(BOM))).scalars().all()}

        if not customers:
            print("✗ No customers found — run seed_data.py first")
            return
        if not products:
            print("✗ No products found — run seed_data.py first")
            return

        created = 0
        for o in ORDERS:
            customer = customers.get(o["customer_name"])
            if not customer:
                print(f"  ✗ Customer not found: {o['customer_name']}")
                continue

            order = SalesOrder(
                id=gen_uuid(),
                order_number=o["order_number"],
                customer_id=customer.id,
                status=o["status"],
                priority=o["priority"],
                inquiry_date=o["inquiry_date"],
                quoted_date=o["quoted_date"],
                requested_delivery_date=o["requested_delivery_date"],
                committed_delivery_date=o["committed_delivery_date"],
                material_cost=o["material_cost"],
                labor_cost=o["labor_cost"],
                overhead_cost=o["overhead_cost"],
                margin_amount=o["margin_amount"],
                total_quoted_price=o["total_quoted_price"],
                notes=o["notes"],
            )
            db.add(order)
            await db.flush()  # get order.id

            for item in o["items"]:
                product = products.get(item["product_name"])
                if not product:
                    print(f"  ✗ Product not found: {item['product_name']}")
                    continue
                bom = boms.get(product.id)
                li = SalesOrderItem(
                    id=gen_uuid(),
                    order_id=order.id,
                    product_id=product.id,
                    bom_id=bom.id if bom else None,
                    quantity=item["quantity"],
                    unit_price=product.base_price,
                    line_total=product.base_price * item["quantity"],
                )
                db.add(li)

            print(
                f"  ✓ {o['order_number']} — {o['customer_name']} ({o['status']}, {len(o['items'])} items)")
            created += 1

        await db.commit()
        print(f"\n{created} orders created.")


if __name__ == "__main__":
    asyncio.run(seed())
