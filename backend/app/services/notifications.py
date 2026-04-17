"""
Email notification service.
Generates notification email drafts for key order lifecycle events.
All emails are stored as EmailDraft records (status=DRAFT) for human review
before being pushed to Gmail.

Trigger points:
  - quote_sent          → customer gets quote summary
  - order_confirmed     → customer gets confirmation + expected delivery
  - production_started  → customer gets "we've started" update
  - delivery_confirmed  → customer gets delivery confirmation
  - po_sent             → supplier gets PO email
  - shortfall_alert     → internal alert to ops team
"""
from __future__ import annotations

from datetime import date
from typing import Optional

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agent import EmailDraft
from app.models.base_model import gen_uuid
from app.models.master import Customer, Supplier
from app.models.orders import PurchaseOrder, SalesOrder


async def _save_draft(
    db: AsyncSession,
    agent: str,
    to_email: str,
    subject: str,
    body: str,
    thread_id: Optional[str] = None,
    cc_email: Optional[str] = None,
) -> EmailDraft:
    draft = EmailDraft(
        id=gen_uuid(),
        agent=agent,
        to_email=to_email,
        cc_email=cc_email,
        subject=subject,
        body=body,
        status="DRAFT",
        thread_id=thread_id,
    )
    db.add(draft)
    await db.commit()
    await db.refresh(draft)
    return draft


# ── Customer notifications ─────────────────────────────────────────────────

async def notify_quote_sent(
    db: AsyncSession,
    order: SalesOrder,
    customer: Customer,
    thread_id: Optional[str] = None,
) -> Optional[EmailDraft]:
    if not customer.email:
        return None

    price = order.total_quoted_price or 0
    body = f"""Dear {customer.contact_person or customer.name},

Thank you for your inquiry. We are pleased to share our quotation for your order.

Order Reference: {order.order_number}
Quoted Price: ₹{price:,.2f}
Valid Until: 15 days from today

Please review the attached quotation and let us know if you have any questions or require any modifications.

We look forward to your confirmation.

Warm regards,
WoodPack Team
"""
    return await _save_draft(
        db,
        agent="SALES",
        to_email=customer.email,
        subject=f"Quotation for Order {order.order_number} — WoodPack",
        body=body,
        thread_id=thread_id,
    )


async def notify_order_confirmed(
    db: AsyncSession,
    order: SalesOrder,
    customer: Customer,
    thread_id: Optional[str] = None,
) -> Optional[EmailDraft]:
    if not customer.email:
        return None

    delivery = order.committed_delivery_date or order.requested_delivery_date
    delivery_str = str(delivery) if delivery else "To be confirmed"
    price = order.final_agreed_price or order.total_quoted_price or 0

    body = f"""Dear {customer.contact_person or customer.name},

We are pleased to confirm your order with us.

Order Reference: {order.order_number}
Confirmed Value: ₹{price:,.2f}
Expected Delivery: {delivery_str}

Our production team will begin work as per the schedule. You can track your order status at any time using your order tracking link.

We will keep you updated on the progress.

Warm regards,
WoodPack Team
"""
    return await _save_draft(
        db,
        agent="SALES",
        to_email=customer.email,
        subject=f"Order Confirmed — {order.order_number}",
        body=body,
        thread_id=thread_id,
    )


async def notify_production_started(
    db: AsyncSession,
    order: SalesOrder,
    customer: Customer,
    projected_delivery: Optional[str] = None,
    thread_id: Optional[str] = None,
) -> Optional[EmailDraft]:
    if not customer.email:
        return None

    delivery_line = f"Projected Delivery: {projected_delivery}" if projected_delivery else ""

    body = f"""Dear {customer.contact_person or customer.name},

Good news — production has started on your order.

Order Reference: {order.order_number}
Status: In Production
{delivery_line}

We will notify you once your order is ready for dispatch.

Warm regards,
WoodPack Team
"""
    return await _save_draft(
        db,
        agent="PRODUCTION",
        to_email=customer.email,
        subject=f"Production Started — {order.order_number}",
        body=body,
        thread_id=thread_id,
    )


async def notify_delivery_confirmed(
    db: AsyncSession,
    order: SalesOrder,
    customer: Customer,
    thread_id: Optional[str] = None,
) -> Optional[EmailDraft]:
    if not customer.email:
        return None

    delivery_date = order.actual_delivery_date or date.today()

    body = f"""Dear {customer.contact_person or customer.name},

We are happy to confirm that your order has been delivered.

Order Reference: {order.order_number}
Delivery Date: {delivery_date}

Thank you for choosing WoodPack. We hope you are satisfied with the quality of our products.

Please do not hesitate to reach out if you have any feedback or require further assistance.

Warm regards,
WoodPack Team
"""
    return await _save_draft(
        db,
        agent="SALES",
        to_email=customer.email,
        subject=f"Order Delivered — {order.order_number}",
        body=body,
        thread_id=thread_id,
    )


# ── Supplier notifications ─────────────────────────────────────────────────

async def notify_po_sent(
    db: AsyncSession,
    po: PurchaseOrder,
    supplier: Supplier,
    items: list[dict],
    thread_id: Optional[str] = None,
) -> Optional[EmailDraft]:
    if not supplier.email:
        return None

    items_text = "\n".join(
        f"  - {item['material']}: {item['quantity']} {item['unit']} @ ₹{item['unit_price']}/unit = ₹{item['line_total']:,.2f}"
        for item in items
    )
    delivery = po.expected_delivery_date or "As soon as possible"

    body = f"""Dear {supplier.contact_person or supplier.name},

Please find below our Purchase Order details.

PO Number: {po.po_number}
Required Delivery By: {delivery}

Items:
{items_text}

Total Amount: ₹{po.total_amount:,.2f}

Please confirm receipt of this PO and advise your earliest delivery date.
All materials must meet our standard quality specifications.
Heat treatment certificate required where applicable.

Payment Terms: 30 days from delivery (preferred suppliers) / Advance (new suppliers)

Regards,
WoodPack Procurement Team
"""
    return await _save_draft(
        db,
        agent="PROCUREMENT",
        to_email=supplier.email,
        subject=f"Purchase Order {po.po_number} — WoodPack",
        body=body,
        thread_id=thread_id,
    )


# ── Internal alerts ────────────────────────────────────────────────────────

async def notify_shortfall_alert(
    db: AsyncSession,
    shortfalls: list[dict],
    ops_email: str,
) -> Optional[EmailDraft]:
    if not shortfalls or not ops_email:
        return None

    lines = "\n".join(
        f"  - {s['material_name']}: need {s['shortfall_qty']} {s['unit']} "
        f"(demand {s['demand_cft']}, available {s['available_cft']})"
        for s in shortfalls
    )

    body = f"""Hi Team,

The following material shortfalls have been detected for active production orders:

{lines}

Please review and raise purchase orders as required.

This is an automated alert from WoodPack AI.
"""
    return await _save_draft(
        db,
        agent="PROCUREMENT",
        to_email=ops_email,
        subject=f"⚠ Material Shortfall Alert — {date.today()}",
        body=body,
    )
