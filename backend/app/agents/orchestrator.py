"""
Agent Orchestrator: coordinates Sales → Production → Procurement flow.
Persists all agent messages to DB as a visible thread.
"""
from datetime import date
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.models.agent import AgentThread, AgentMessage, ApprovalRequest, EmailDraft
from app.models.master import BOMItem, BOMOperation, Machine, WorkerRole, Supplier, SupplierMaterial, Material
from app.models.inventory import Inventory
from app.agents.sales_agent import run_sales_agent
from app.agents.production_agent import run_production_agent
from app.agents.procurement_agent import run_procurement_agent
from app.services.pricing import calculate_quote
from app.models.base_model import gen_uuid


async def _log_message(db: AsyncSession, thread_id: str, sender: str, content: str, msg_type: str = "TEXT", metadata: dict = None):
    msg = AgentMessage(
        id=gen_uuid(),
        thread_id=thread_id,
        sender=sender,
        message_type=msg_type,
        content=content,
        extra_data=metadata,
    )
    db.add(msg)
    await db.flush()


async def _get_inventory(db: AsyncSession) -> list[dict]:
    result = await db.execute(
        select(Inventory, Material)
        .join(Material, Inventory.material_id == Material.id)
    )
    rows = result.all()
    return [
        {
            "material_name": mat.name,
            "quantity_available": inv.quantity_available,
            "quantity_reserved": inv.quantity_reserved,
            "unit": inv.unit,
            "length_mm": mat.length_mm,
            "width_mm": mat.width_mm,
            "thickness_mm": mat.thickness_mm,
        }
        for inv, mat in rows
    ]


async def _get_machines(db: AsyncSession) -> list[dict]:
    result = await db.execute(select(Machine).where(Machine.is_active == True))
    return [{"machine_type": m.machine_type, "capacity_hours_per_day": m.capacity_hours_per_day} for m in result.scalars()]


async def _get_worker_roles(db: AsyncSession) -> list[dict]:
    result = await db.execute(select(WorkerRole).where(WorkerRole.is_active == True))
    return [{"role_name": w.role_name, "count": w.count, "hours_per_day": w.hours_per_day, "cost_per_hour": w.cost_per_hour} for w in result.scalars()]


async def _get_bom_data(db: AsyncSession, bom_id: str) -> dict:
    items_result = await db.execute(
        select(BOMItem, Material)
        .join(Material, BOMItem.material_id == Material.id)
        .where(BOMItem.bom_id == bom_id)
    )
    items = [
        {
            "material_name": mat.name,
            "quantity": item.quantity,
            "unit": item.unit,
            "req_length_mm": item.req_length_mm,
            "req_width_mm": item.req_width_mm,
            "req_thickness_mm": item.req_thickness_mm,
            "tolerance_pct": item.tolerance_pct,
            "cost_per_unit": mat.cost_per_unit,
        }
        for item, mat in items_result.all()
    ]
    ops_result = await db.execute(
        select(BOMOperation).where(BOMOperation.bom_id ==
                                   bom_id).order_by(BOMOperation.sequence)
    )
    ops = [
        {
            "sequence": op.sequence,
            "operation_name": op.operation_name,
            "operation_type": op.operation_type,
            "machine_type_required": op.machine_type_required,
            "worker_role_required": op.worker_role_required,
            "time_per_unit_hours": op.time_per_unit_hours,
            "is_seasoning": op.is_seasoning,
            "seasoning_days": op.seasoning_days,
        }
        for op in ops_result.scalars()
    ]
    return {"items": items, "operations": ops}


async def _get_suppliers_with_materials(db: AsyncSession) -> list[dict]:
    result = await db.execute(
        select(Supplier, SupplierMaterial, Material)
        .join(SupplierMaterial, Supplier.id == SupplierMaterial.supplier_id)
        .join(Material, SupplierMaterial.material_id == Material.id)
        .where(Supplier.is_active == True)
    )
    supplier_map = {}
    for sup, sm, mat in result.all():
        if sup.id not in supplier_map:
            supplier_map[sup.id] = {
                "id": sup.id,
                "name": sup.name,
                "email": sup.email,
                "is_preferred": sup.is_preferred,
                "materials": [],
            }
        supplier_map[sup.id]["materials"].append({
            "material_name": mat.name,
            "unit_price": sm.unit_price,
            "lead_time_days": sm.lead_time_days,
            "heat_treatment_available": sm.heat_treatment_available,
        })
    return list(supplier_map.values())


async def process_sales_inquiry(
    db: AsyncSession,
    inquiry_text: str,
    customer_name: str,
    customer_email: str,
    order_items_input: list[dict],  # [{product_id, bom_id, quantity}]
    requested_delivery_date: str = None,
    linked_email_id: str = None,
) -> dict:
    """
    Full orchestration: Sales → Production → Procurement → Approval.
    Returns thread_id and summary.
    """
    # Create agent thread
    thread = AgentThread(
        id=gen_uuid(),
        title=f"Inquiry: {customer_name} - {date.today()}",
        thread_type="SALES_INQUIRY",
        initiating_agent="SALES",
        status="ACTIVE",
        linked_email_id=linked_email_id,
        context={"customer_name": customer_name,
                 "customer_email": customer_email},
    )
    db.add(thread)
    await db.flush()
    thread_id = thread.id

    await _log_message(db, thread_id, "HUMAN", f"New inquiry from {customer_name}: {inquiry_text[:200]}...", "TEXT")
    await _log_message(db, thread_id, "SALES", "Received inquiry. Parsing and checking production feasibility...", "ACTION")

    # Load data
    inventory = await _get_inventory(db)
    machines = await _get_machines(db)
    worker_roles = await _get_worker_roles(db)

    # Build order items with BOM data
    order_items = []
    for item in order_items_input:
        bom_data = await _get_bom_data(db, item["bom_id"])
        order_items.append({
            "product_id": item["product_id"],
            "bom_id": item["bom_id"],
            "quantity": item["quantity"],
            "bom_items": bom_data["items"],
            "operations": bom_data["operations"],
        })

    # Run Production Agent
    await _log_message(db, thread_id, "SALES", "Asking Production Planning Agent for capacity and timeline...", "QUERY")
    prod_result = await run_production_agent(
        order_items=order_items,
        inventory=inventory,
        machines=machines,
        worker_roles=worker_roles,
        requested_delivery_date=requested_delivery_date,
    )

    for msg in prod_result["messages"]:
        await _log_message(db, thread_id, "PRODUCTION", msg.content, "RESPONSE")

    # If procurement needed, run Procurement Agent
    procurement_result = None
    if prod_result.get("procurement_needed"):
        await _log_message(
            db, thread_id, "PRODUCTION",
            f"Material shortfall detected: {prod_result['procurement_needed']}. Escalating to Procurement Agent.",
            "ACTION",
        )
        suppliers = await _get_suppliers_with_materials(db)
        procurement_result = await run_procurement_agent(
            procurement_requests=prod_result["procurement_needed"],
            suppliers=suppliers,
        )
        for msg in procurement_result["messages"]:
            await _log_message(db, thread_id, "PROCUREMENT", msg.content, "RESPONSE")

    # Calculate pricing
    worker_rates = {w["role_name"]: w["cost_per_hour"] for w in worker_roles}
    pricing = None
    if order_items:
        first_item = order_items[0]
        pricing = calculate_quote(
            bom_items=first_item["bom_items"],
            operations=first_item["operations"],
            worker_rates=worker_rates,
            quantity=first_item["quantity"],
        )

    # Run Sales Agent to generate quote
    sales_result = await run_sales_agent(
        inquiry_text=inquiry_text,
        customer_name=customer_name,
        customer_email=customer_email,
        production_feasibility={
            "feasible": prod_result["feasible"],
            "earliest_delivery": prod_result.get("earliest_delivery_date"),
            "schedule": prod_result.get("schedule"),
            "procurement_needed": prod_result.get("procurement_needed"),
            "procurement_earliest_date": procurement_result.get("earliest_material_date") if procurement_result else None,
        },
        pricing=pricing,
        order_items=order_items_input,
    )

    for msg in sales_result["messages"]:
        await _log_message(db, thread_id, "SALES", msg.content, "RESPONSE")

    # Create approval request for the quote email
    approval = ApprovalRequest(
        id=gen_uuid(),
        thread_id=thread_id,
        requested_by_agent="SALES",
        approval_type="QUOTE_SEND",
        title=f"Quote for {customer_name}",
        description="Sales Agent has drafted a quote email. Please review and approve.",
        payload={
            "draft_email": sales_result.get("draft_email"),
            "pricing": pricing,
            "production_schedule": prod_result.get("schedule"),
            "procurement_needed": prod_result.get("procurement_needed"),
            "customer_email": customer_email,
        },
        status="PENDING",
    )
    db.add(approval)

    # Create email draft record
    if sales_result.get("draft_email"):
        draft = EmailDraft(
            id=gen_uuid(),
            agent="SALES",
            thread_id=thread_id,
            approval_id=approval.id,
            to_email=customer_email,
            subject=f"Quote for your inquiry - {customer_name}",
            body=sales_result["draft_email"],
            status="DRAFT",
        )
        db.add(draft)

    # Create PO approval requests if procurement needed
    if procurement_result and procurement_result.get("draft_emails"):
        for po_draft in procurement_result["draft_emails"]:
            po_approval = ApprovalRequest(
                id=gen_uuid(),
                thread_id=thread_id,
                requested_by_agent="PROCUREMENT",
                approval_type="PO_SEND",
                title=f"PO to {po_draft['supplier_name']} for {po_draft['material_name']}",
                description="Procurement Agent has drafted a PO email. Please review and approve.",
                payload=po_draft,
                status="PENDING",
            )
            db.add(po_approval)
            email_draft = EmailDraft(
                id=gen_uuid(),
                agent="PROCUREMENT",
                thread_id=thread_id,
                approval_id=po_approval.id,
                to_email=po_draft["to_email"],
                subject=po_draft["subject"],
                body=po_draft["body"],
                status="DRAFT",
            )
            db.add(email_draft)

    await db.commit()

    return {
        "thread_id": thread_id,
        "feasible": prod_result["feasible"],
        "earliest_delivery": prod_result.get("earliest_delivery_date"),
        "pricing": pricing,
        "procurement_needed": prod_result.get("procurement_needed"),
        "pending_approvals": 1 + (len(procurement_result["draft_emails"]) if procurement_result else 0),
    }
