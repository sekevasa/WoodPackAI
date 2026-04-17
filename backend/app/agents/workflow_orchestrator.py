"""
Workflow Orchestrator — coordinates all agent workflows with CRM data.
Replaces/extends the original orchestrator.py for the new workflow set.
"""
from __future__ import annotations
from datetime import date, timedelta
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc

from app.models.agent import AgentThread, AgentMessage, ApprovalRequest, EmailDraft
from app.models.master import Customer, Product
from app.models.crm import Contact, EntityLocation, LeadPreferredProduct, ResearchNote, CommunicationLog, FollowUpTask
from app.models.inventory import Inventory
from app.models.master import Material
from app.models.base_model import gen_uuid
from app.agents.base_agent import build_system_prompt


async def _log(db, thread_id, sender, content, msg_type="TEXT"):
    db.add(AgentMessage(
        id=gen_uuid(), thread_id=thread_id,
        sender=sender, message_type=msg_type, content=content,
    ))
    await db.flush()


async def _load_customer_context(db: AsyncSession, customer_id: str) -> dict:
    """Load full CRM context for a customer/lead."""
    customer = await db.get(Customer, customer_id)
    if not customer:
        return {}

    # Contacts
    contacts_result = await db.execute(
        select(Contact).where(
            Contact.entity_id == customer_id,
            Contact.entity_type == "CUSTOMER",
            Contact.is_active == True,
        ).order_by(Contact.is_primary.desc())
    )
    contacts = contacts_result.scalars().all()
    primary = next((c for c in contacts if c.is_primary),
                   contacts[0] if contacts else None)
    secondary = [c for c in contacts if not c.is_primary]

    # Primary location
    loc_result = await db.execute(
        select(EntityLocation).where(
            EntityLocation.entity_id == customer_id,
            EntityLocation.entity_type == "CUSTOMER",
            EntityLocation.location_type == "COMMUNICATION",
            EntityLocation.is_primary == True,
            EntityLocation.is_active == True,
        ).limit(1)
    )
    loc = loc_result.scalar_one_or_none()
    location_str = None
    if loc:
        location_str = ", ".join(filter(None, [loc.city, loc.state]))

    # Preferred products
    pp_result = await db.execute(
        select(LeadPreferredProduct, Product)
        .outerjoin(Product, LeadPreferredProduct.product_id == Product.id)
        .where(LeadPreferredProduct.customer_id == customer_id, LeadPreferredProduct.is_active == True)
    )
    preferred_products = [
        {
            "product_name": prod.name if prod else None,
            "product_description": pp.product_description,
            "target_price": pp.target_price,
            "estimated_monthly_qty": pp.estimated_monthly_qty,
        }
        for pp, prod in pp_result.all()
    ]

    return {
        "customer": customer,
        "primary_contact": {
            "first_name": primary.first_name,
            "last_name": primary.last_name,
            "role": primary.role,
            "email": primary.email,
            "phone": primary.phone,
            "whatsapp": primary.whatsapp,
        } if primary else {},
        "secondary_contacts": [
            {"first_name": c.first_name, "email": c.email, "whatsapp": c.whatsapp}
            for c in secondary
        ],
        "preferred_products": preferred_products,
        "primary_location": location_str,
    }


# ── Workflow 1: Outbound Sales Target Pipeline ─────────────────────────────

async def run_outbound_sales_workflow(
    db: AsyncSession,
    customer_id: str,
) -> dict:
    """
    Trigger outbound sales workflow for a lead.
    Creates approval request with draft email + schedules follow-up tasks.
    """
    from app.agents.outbound_sales_agent import run_outbound_sales_agent

    ctx = await _load_customer_context(db, customer_id)
    customer = ctx.get("customer")
    if not customer:
        return {"error": "Customer not found"}

    knowledge_context = await build_system_prompt("SALES", db)

    # Create thread
    thread = AgentThread(
        id=gen_uuid(),
        title=f"Outbound: {customer.name}",
        thread_type="OUTBOUND_SALES",
        initiating_agent="SALES",
        status="ACTIVE",
        context={"customer_id": customer_id},
    )
    db.add(thread)
    await db.flush()

    await _log(db, thread.id, "SYSTEM", f"Outbound sales workflow started for {customer.name}", "ACTION")

    result = await run_outbound_sales_agent(
        customer_id=customer_id,
        customer_name=customer.name,
        primary_contact=ctx.get("primary_contact"),
        secondary_contacts=ctx.get("secondary_contacts", []),
        preferred_products=ctx.get("preferred_products", []),
        company_profile=customer.company_profile,
        current_supplier=customer.current_supplier,
        primary_location=ctx.get("primary_location"),
        followup_frequency_days=customer.followup_frequency_days or 7,
        max_followups=customer.max_followups or 3,
        knowledge_context=knowledge_context,
    )

    for msg in result.get("messages", []):
        await _log(db, thread.id, "SALES", msg.content, "RESPONSE")

    if result.get("error"):
        await db.commit()
        return {"error": result["error"], "thread_id": thread.id}

    # Create approval request
    approval = ApprovalRequest(
        id=gen_uuid(),
        thread_id=thread.id,
        requested_by_agent="SALES",
        approval_type="EMAIL_SEND",
        title=f"Outbound email to {customer.name}",
        description=f"Review and approve outbound email to {ctx.get('primary_contact', {}).get('first_name', customer.name)}",
        payload={
            "draft_subject": result.get("draft_subject"),
            "draft_email": result.get("draft_email"),
            "to_email": result.get("to_email"),
            "cc_emails": result.get("cc_emails", []),
            "customer_id": customer_id,
            "customer_name": customer.name,
        },
        status="PENDING",
    )
    db.add(approval)
    await db.flush()

    # Email draft
    if result.get("to_email"):
        db.add(EmailDraft(
            id=gen_uuid(),
            agent="SALES",
            thread_id=thread.id,
            approval_id=approval.id,
            to_email=result["to_email"],
            cc_email=",".join(result.get("cc_emails", [])) or None,
            subject=result.get("draft_subject", ""),
            body=result.get("draft_email", ""),
            status="DRAFT",
        ))

    # Create follow-up tasks
    for task in result.get("followup_tasks", []):
        due = None
        if task.get("due_date"):
            try:
                due = date.fromisoformat(task["due_date"])
            except Exception:
                pass
        db.add(FollowUpTask(
            id=gen_uuid(),
            customer_id=customer_id,
            workflow_type="OUTBOUND_SALES",
            channel=task.get("channel", "EMAIL"),
            subject=task.get("subject"),
            draft_content=task.get("draft_content"),
            due_date=due,
            followup_number=task.get("followup_number", 1),
            status="PENDING",
        ))

    await db.commit()
    return {
        "thread_id": thread.id,
        "approval_id": approval.id,
        "followup_tasks_created": len(result.get("followup_tasks", [])),
    }


# ── Workflow 2: Inbound Sales Customer Enquiry ─────────────────────────────

async def run_inbound_sales_workflow(
    db: AsyncSession,
    enquiry_text: str,
    channel: str = "EMAIL",
    sender_email: str = None,
    customer_id: str = None,
) -> dict:
    """
    Handle inbound customer enquiry.
    Detects existing customer vs new lead, runs pricing, composes response.
    """
    from app.agents.inbound_sales_agent import run_inbound_sales_agent

    # Detect existing customer
    is_existing = False
    customer = None
    if customer_id:
        customer = await db.get(Customer, customer_id)
        is_existing = customer is not None and customer.entity_type == "CUSTOMER"
    elif sender_email:
        result = await db.execute(
            select(Customer).where(Customer.email == sender_email).limit(1)
        )
        customer = result.scalar_one_or_none()
        if customer:
            customer_id = customer.id
            is_existing = customer.entity_type == "CUSTOMER"

    ctx = {}
    if customer_id:
        ctx = await _load_customer_context(db, customer_id)

    knowledge_context = await build_system_prompt("SALES", db)

    # Create thread
    thread = AgentThread(
        id=gen_uuid(),
        title=f"Inbound: {customer.name if customer else sender_email or 'Unknown'}",
        thread_type="INBOUND_SALES",
        initiating_agent="SALES",
        status="ACTIVE",
        context={"customer_id": customer_id, "channel": channel},
    )
    db.add(thread)
    await db.flush()

    await _log(db, thread.id, "HUMAN", f"Enquiry via {channel}: {enquiry_text[:200]}", "TEXT")

    primary_contact = ctx.get("primary_contact", {})
    result = await run_inbound_sales_agent(
        enquiry_text=enquiry_text,
        channel=channel,
        sender_email=sender_email,
        customer_id=customer_id,
        customer_name=customer.name if customer else None,
        is_existing_customer=is_existing,
        primary_contact_name=primary_contact.get("first_name"),
        company_profile=customer.company_profile if customer else None,
        to_email=primary_contact.get("email") or sender_email,
        cc_emails=[c["email"]
                   for c in ctx.get("secondary_contacts", []) if c.get("email")],
        knowledge_context=knowledge_context,
    )

    for msg in result.get("messages", []):
        await _log(db, thread.id, "SALES", msg.content, "RESPONSE")

    # Log communication
    db.add(CommunicationLog(
        id=gen_uuid(),
        customer_id=customer_id,
        channel=channel,
        direction="INBOUND",
        subject="Customer Enquiry",
        summary=enquiry_text[:500],
        outcome="QUOTE_REQUESTED",
        raw_content=enquiry_text,
    ))

    # Create approval
    approval = ApprovalRequest(
        id=gen_uuid(),
        thread_id=thread.id,
        requested_by_agent="SALES",
        approval_type="QUOTE_SEND",
        title=f"Quote response to {customer.name if customer else 'new lead'}",
        description="Review and approve quote response email",
        payload={
            "draft_subject": result.get("draft_subject"),
            "draft_email": result.get("draft_email"),
            "to_email": result.get("to_email"),
            "cc_emails": result.get("cc_emails", []),
            "customer_id": customer_id,
            "parsed_items": result.get("parsed_items", []),
        },
        status="PENDING",
    )
    db.add(approval)
    await db.flush()

    if result.get("to_email"):
        db.add(EmailDraft(
            id=gen_uuid(),
            agent="SALES",
            thread_id=thread.id,
            approval_id=approval.id,
            to_email=result["to_email"],
            cc_email=",".join(result.get("cc_emails", [])) or None,
            subject=result.get("draft_subject", ""),
            body=result.get("draft_email", ""),
            status="DRAFT",
        ))

    await db.commit()
    return {
        "thread_id": thread.id,
        "approval_id": approval.id,
        "is_existing_customer": is_existing,
        "parsed_items": result.get("parsed_items", []),
    }


# ── Workflow 3: Lead Research ──────────────────────────────────────────────

async def run_research_workflow(db: AsyncSession, customer_id: str) -> dict:
    """Run research agent for a lead/customer and persist results."""
    from app.agents.research_agent import run_research_agent
    import datetime

    customer = await db.get(Customer, customer_id)
    if not customer:
        return {"error": "Customer not found"}

    # Load previous notes
    notes_result = await db.execute(
        select(ResearchNote)
        .where(ResearchNote.customer_id == customer_id)
        .order_by(desc(ResearchNote.researched_at)).limit(5)
    )
    prev_notes = [n.content for n in notes_result.scalars().all()]

    knowledge_context = await build_system_prompt("SALES", db)

    result = await run_research_agent(
        customer_id=customer_id,
        customer_name=customer.name,
        existing_profile=customer.company_profile,
        previous_notes=prev_notes,
        knowledge_context=knowledge_context,
    )

    now = datetime.datetime.utcnow()
    db.add(ResearchNote(
        id=gen_uuid(),
        customer_id=customer_id,
        source="web_search",
        content=result.get("raw_search_content") or "No content",
        researched_at=now,
    ))

    customer.company_profile = result.get(
        "updated_profile") or customer.company_profile
    customer.last_researched_at = now.isoformat()

    await db.commit()
    return {
        "customer_id": customer_id,
        "updated_profile": customer.company_profile,
        "researched_at": now.isoformat(),
    }


# ── Workflow 5: Inventory Reorder ──────────────────────────────────────────

async def run_inventory_reorder_workflow(
    db: AsyncSession,
    reorder_levels: dict = None,
) -> dict:
    """Check inventory levels and create procurement plan approval if needed."""
    from app.agents.inventory_reorder_agent import run_inventory_reorder_agent

    # Load inventory
    inv_result = await db.execute(
        select(Inventory, Material)
        .join(Material, Inventory.material_id == Material.id)
    )
    inventory = [
        {
            "material_name": mat.name,
            "quantity_available": inv.quantity_available,
            "unit": inv.unit,
            "length_mm": mat.length_mm,
            "width_mm": mat.width_mm,
            "thickness_mm": mat.thickness_mm,
        }
        for inv, mat in inv_result.all()
    ]

    # Default reorder levels if not provided
    if not reorder_levels:
        reorder_levels = {}
        for item in inventory:
            if item["quantity_available"] < 10:
                reorder_levels[item["material_name"]] = 20

    knowledge_context = await build_system_prompt("PRODUCTION", db)

    result = await run_inventory_reorder_agent(
        inventory=inventory,
        reorder_levels=reorder_levels,
        knowledge_context=knowledge_context,
    )

    if result.get("action_required") == "DONE":
        return {"message": "All inventory levels healthy", "procurement_needed": []}

    # Create thread + approval
    thread = AgentThread(
        id=gen_uuid(),
        title=f"Inventory Reorder — {date.today()}",
        thread_type="INVENTORY_REORDER",
        initiating_agent="PRODUCTION",
        status="ACTIVE",
    )
    db.add(thread)
    await db.flush()

    for msg in result.get("messages", []):
        await _log(db, thread.id, "PRODUCTION", msg.content, "RESPONSE")

    approval = ApprovalRequest(
        id=gen_uuid(),
        thread_id=thread.id,
        requested_by_agent="PRODUCTION",
        approval_type="PROCUREMENT_DECISION",
        title=f"Inventory Reorder Plan — {len(result.get('procurement_needed', []))} material(s)",
        description=result.get(
            "plan_summary", "Review inventory reorder plan"),
        payload={
            "below_reorder": result.get("below_reorder", []),
            "conversion_plans": result.get("conversion_plans", []),
            "procurement_needed": result.get("procurement_needed", []),
            "plan_summary": result.get("plan_summary"),
        },
        status="PENDING",
    )
    db.add(approval)
    await db.commit()

    return {
        "thread_id": thread.id,
        "approval_id": approval.id,
        "below_reorder": result.get("below_reorder", []),
        "procurement_needed": result.get("procurement_needed", []),
    }


# ── Workflow 7: Communication Log via Agent Hub ────────────────────────────

async def run_communication_log_workflow(
    db: AsyncSession,
    user_message: str,
    conversation_history: list,
    customer_id: str = None,
) -> dict:
    """
    Process a user message in Agent Hub chat as a communication log entry.
    Returns agent reply + persists log + creates follow-up task if needed.
    """
    from app.agents.communication_agent import run_communication_agent

    knowledge_context = await build_system_prompt("SALES", db)

    result = await run_communication_agent(
        user_message=user_message,
        conversation_history=conversation_history,
        customer_id=customer_id,
        knowledge_context=knowledge_context,
    )

    # If we have enough data, persist the communication log
    if result.get("action_required") == "LOG" and result.get("comm_log_payload"):
        payload = result["comm_log_payload"]
        if customer_id:
            payload["customer_id"] = customer_id
        if payload.get("customer_id"):
            db.add(CommunicationLog(
                id=gen_uuid(),
                customer_id=payload["customer_id"],
                channel=payload.get("channel", "PHONE"),
                direction=payload.get("direction", "INBOUND"),
                summary=payload.get("summary", ""),
                outcome=payload.get("outcome", "OTHER"),
                raw_content=payload.get("raw_content", ""),
            ))

        # Create follow-up task if needed
        if result.get("followup_task_payload") and payload.get("customer_id"):
            ft = result["followup_task_payload"]
            due = None
            if ft.get("due_date"):
                try:
                    due = date.fromisoformat(ft["due_date"])
                except Exception:
                    pass
            db.add(FollowUpTask(
                id=gen_uuid(),
                customer_id=payload["customer_id"],
                workflow_type=ft.get("workflow_type", "GENERAL"),
                channel=ft.get("channel", "EMAIL"),
                subject=ft.get("subject"),
                draft_content=ft.get("draft_content"),
                due_date=due,
                followup_number=1,
                status="PENDING",
            ))

        await db.commit()

    return {
        "reply": result.get("agent_reply") or "I've noted that.",
        "action_required": result.get("action_required"),
        "workflow_context": result.get("workflow_context"),
        "extracted_data": result.get("extracted_data"),
        "logged": result.get("action_required") == "LOG",
    }
