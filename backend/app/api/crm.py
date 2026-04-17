"""
CRM API: Leads/Customers (unified), Contacts, Locations,
Preferred Products, Communication Log, Follow-up Tasks, Research.
"""
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc, func
from pydantic import BaseModel
from typing import Optional
import datetime
import csv
import io

from app.core.database import get_db
from app.core.auth import get_current_user
from app.models.master import Customer, Product
from app.models.crm import (
    ContactRole, Contact, EntityLocation, LeadPreferredProduct,
    ResearchNote, CommunicationLog, FollowUpTask,
)
from app.models.base_model import gen_uuid

router = APIRouter(prefix="/crm", tags=["crm"])


# ── Schemas ────────────────────────────────────────────────────────────────

class LeadIn(BaseModel):
    name: str
    entity_type: str = "LEAD"          # LEAD | CUSTOMER
    lead_status: Optional[str] = "ACTIVE"
    gst_number: Optional[str] = None
    current_supplier: Optional[str] = None
    annual_spend_estimate: Optional[float] = None
    research_frequency: Optional[str] = "MONTHLY"
    followup_frequency_days: Optional[int] = 7
    max_followups: Optional[int] = 3
    notes: Optional[str] = None


class ContactIn(BaseModel):
    entity_type: str
    entity_id: str
    first_name: str
    last_name: Optional[str] = None
    role: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    whatsapp: Optional[str] = None
    is_primary: bool = False
    notes: Optional[str] = None


class LocationIn(BaseModel):
    entity_type: str
    entity_id: str
    location_type: str                 # COMMUNICATION | DELIVERY
    label: Optional[str] = None
    address_line1: Optional[str] = None
    address_line2: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    pincode: Optional[str] = None
    country: str = "India"
    is_primary: bool = False


class PreferredProductIn(BaseModel):
    customer_id: str
    product_id: Optional[str] = None
    product_description: Optional[str] = None
    target_price: Optional[float] = None
    estimated_monthly_qty: Optional[int] = None
    notes: Optional[str] = None


class CommLogIn(BaseModel):
    customer_id: str
    contact_id: Optional[str] = None
    channel: str                       # EMAIL | WHATSAPP | PHONE | MEETING | OTHER
    direction: str = "OUTBOUND"
    subject: Optional[str] = None
    summary: Optional[str] = None
    outcome: Optional[str] = None
    communicated_at: Optional[str] = None
    raw_content: Optional[str] = None


class FollowUpIn(BaseModel):
    customer_id: str
    contact_id: Optional[str] = None
    workflow_type: str = "GENERAL"
    channel: str = "EMAIL"
    subject: Optional[str] = None
    draft_content: Optional[str] = None
    due_date: Optional[str] = None
    followup_number: int = 1


# ── Contact Roles (master) ─────────────────────────────────────────────────

@router.get("/contact-roles")
async def list_contact_roles(db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    result = await db.execute(select(ContactRole).where(ContactRole.is_active == True).order_by(ContactRole.name))
    return [{"id": r.id, "name": r.name} for r in result.scalars()]


@router.post("/contact-roles")
async def create_contact_role(data: dict, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    role = ContactRole(id=gen_uuid(), name=data["name"])
    db.add(role)
    await db.commit()
    return {"id": role.id, "name": role.name}


# ── Leads / Customers (unified) ────────────────────────────────────────────

def _customer_dict(c: Customer) -> dict:
    return {
        "id": c.id, "name": c.name, "entity_type": c.entity_type,
        "lead_status": c.lead_status, "gst_number": c.gst_number,
        "email": c.email, "phone": c.phone,
        "current_supplier": c.current_supplier,
        "annual_spend_estimate": c.annual_spend_estimate,
        "company_profile": c.company_profile,
        "last_researched_at": c.last_researched_at,
        "research_frequency": c.research_frequency,
        "followup_frequency_days": c.followup_frequency_days,
        "max_followups": c.max_followups,
        "is_active": c.is_active,
        "created_at": str(c.created_at),
    }


@router.get("/leads")
async def list_leads(
    entity_type: Optional[str] = None,
    lead_status: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    q = select(Customer).order_by(Customer.is_active.desc(), Customer.name)
    if entity_type:
        q = q.where(Customer.entity_type == entity_type.upper())
    if lead_status:
        q = q.where(Customer.lead_status == lead_status.upper())
    result = await db.execute(q)
    return [_customer_dict(c) for c in result.scalars()]


@router.post("/leads")
async def create_lead(
    data: LeadIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    c = Customer(
        id=gen_uuid(), name=data.name,
        entity_type=data.entity_type.upper(),
        lead_status=data.lead_status,
        gst_number=data.gst_number,
        current_supplier=data.current_supplier,
        annual_spend_estimate=data.annual_spend_estimate,
        research_frequency=data.research_frequency,
        followup_frequency_days=data.followup_frequency_days,
        max_followups=data.max_followups,
        is_active=True,
    )
    db.add(c)
    await db.commit()
    await db.refresh(c)
    return _customer_dict(c)


@router.put("/leads/{id}")
async def update_lead(
    id: str, data: LeadIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    c = await db.get(Customer, id)
    if not c:
        raise HTTPException(404, "Not found")
    for k, v in data.model_dump(exclude_none=True).items():
        setattr(c, k, v)
    await db.commit()
    return _customer_dict(c)


@router.post("/leads/{id}/convert")
async def convert_lead_to_customer(
    id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Change entity_type from LEAD to CUSTOMER."""
    c = await db.get(Customer, id)
    if not c:
        raise HTTPException(404, "Not found")
    c.entity_type = "CUSTOMER"
    c.lead_status = "CONVERTED"
    await db.commit()
    return _customer_dict(c)


@router.patch("/leads/{id}/toggle-active")
async def toggle_lead_active(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    c = await db.get(Customer, id)
    if not c:
        raise HTTPException(404, "Not found")
    c.is_active = not c.is_active
    if not c.is_active and c.entity_type == "LEAD":
        c.lead_status = "INACTIVE"
    await db.commit()
    return {"id": id, "is_active": c.is_active}


# ── Bulk import leads via CSV/template ────────────────────────────────────

@router.post("/leads/bulk-import")
async def bulk_import_leads(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    CSV columns: name, email, phone, whatsapp, contact_first_name, contact_last_name,
    contact_role, city, state, pincode, current_supplier, annual_spend_estimate,
    preferred_product, target_price
    """
    content = await file.read()
    reader = csv.DictReader(io.StringIO(content.decode("utf-8-sig")))
    created = []
    errors = []
    for i, row in enumerate(reader):
        try:
            name = row.get("name", "").strip()
            if not name:
                errors.append({"row": i + 2, "error": "name is required"})
                continue
            c = Customer(
                id=gen_uuid(), name=name,
                entity_type="LEAD", lead_status="ACTIVE",
                email=row.get("email", "").strip() or None,
                phone=row.get("phone", "").strip() or None,
                current_supplier=row.get(
                    "current_supplier", "").strip() or None,
                annual_spend_estimate=float(row["annual_spend_estimate"]) if row.get(
                    "annual_spend_estimate") else None,
                is_active=True,
            )
            db.add(c)
            await db.flush()

            # Primary contact
            fn = row.get("contact_first_name", "").strip()
            if fn:
                db.add(Contact(
                    id=gen_uuid(), entity_type="CUSTOMER", entity_id=c.id,
                    first_name=fn,
                    last_name=row.get("contact_last_name", "").strip() or None,
                    role=row.get("contact_role", "").strip() or None,
                    email=row.get("email", "").strip() or None,
                    phone=row.get("phone", "").strip() or None,
                    whatsapp=row.get("whatsapp", "").strip() or None,
                    is_primary=True,
                ))

            # Primary location
            city = row.get("city", "").strip()
            if city:
                db.add(EntityLocation(
                    id=gen_uuid(), entity_type="CUSTOMER", entity_id=c.id,
                    location_type="COMMUNICATION", label="Primary",
                    city=city,
                    state=row.get("state", "").strip() or None,
                    pincode=row.get("pincode", "").strip() or None,
                    is_primary=True,
                ))
                db.add(EntityLocation(
                    id=gen_uuid(), entity_type="CUSTOMER", entity_id=c.id,
                    location_type="DELIVERY", label="Primary",
                    city=city,
                    state=row.get("state", "").strip() or None,
                    pincode=row.get("pincode", "").strip() or None,
                    is_primary=True,
                ))

            created.append(c.id)
        except Exception as e:
            errors.append({"row": i + 2, "error": str(e)})

    await db.commit()
    return {"created": len(created), "errors": errors}


# ── Contacts ───────────────────────────────────────────────────────────────

@router.get("/contacts")
async def list_contacts(
    entity_type: str, entity_id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    result = await db.execute(
        select(Contact).where(
            Contact.entity_type == entity_type.upper(),
            Contact.entity_id == entity_id,
            Contact.is_active == True,
        ).order_by(Contact.is_primary.desc(), Contact.first_name)
    )
    rows = result.scalars().all()
    return [
        {
            "id": r.id, "first_name": r.first_name, "last_name": r.last_name,
            "role": r.role, "email": r.email, "phone": r.phone,
            "whatsapp": r.whatsapp, "is_primary": r.is_primary,
            "notes": r.notes,
        }
        for r in rows
    ]


@router.post("/contacts")
async def create_contact(data: ContactIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    # If setting as primary, demote existing primary
    if data.is_primary:
        existing = await db.execute(
            select(Contact).where(
                Contact.entity_type == data.entity_type.upper(),
                Contact.entity_id == data.entity_id,
                Contact.is_primary == True,
            )
        )
        for c in existing.scalars():
            c.is_primary = False
    contact = Contact(
        id=gen_uuid(), **{**data.model_dump(), "entity_type": data.entity_type.upper()})
    db.add(contact)
    await db.commit()
    return {"id": contact.id}


@router.put("/contacts/{id}")
async def update_contact(id: str, data: ContactIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    contact = await db.get(Contact, id)
    if not contact:
        raise HTTPException(404, "Contact not found")
    if data.is_primary and not contact.is_primary:
        existing = await db.execute(
            select(Contact).where(
                Contact.entity_type == contact.entity_type,
                Contact.entity_id == contact.entity_id,
                Contact.is_primary == True,
            )
        )
        for c in existing.scalars():
            c.is_primary = False
    for k, v in data.model_dump(exclude={"entity_type", "entity_id"}).items():
        setattr(contact, k, v)
    await db.commit()
    return {"success": True}


@router.patch("/contacts/{id}/toggle-active")
async def toggle_contact(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    c = await db.get(Contact, id)
    if not c:
        raise HTTPException(404, "Not found")
    c.is_active = not c.is_active
    await db.commit()
    return {"id": id, "is_active": c.is_active}


# ── Locations ──────────────────────────────────────────────────────────────

@router.get("/locations")
async def list_locations(
    entity_type: str, entity_id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    result = await db.execute(
        select(EntityLocation).where(
            EntityLocation.entity_type == entity_type.upper(),
            EntityLocation.entity_id == entity_id,
            EntityLocation.is_active == True,
        ).order_by(EntityLocation.location_type, EntityLocation.is_primary.desc())
    )
    rows = result.scalars().all()
    return [
        {
            "id": r.id, "location_type": r.location_type, "label": r.label,
            "address_line1": r.address_line1, "address_line2": r.address_line2,
            "city": r.city, "state": r.state, "pincode": r.pincode,
            "country": r.country, "is_primary": r.is_primary,
        }
        for r in rows
    ]


@router.post("/locations")
async def create_location(data: LocationIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    if data.is_primary:
        existing = await db.execute(
            select(EntityLocation).where(
                EntityLocation.entity_type == data.entity_type.upper(),
                EntityLocation.entity_id == data.entity_id,
                EntityLocation.location_type == data.location_type,
                EntityLocation.is_primary == True,
            )
        )
        for loc in existing.scalars():
            loc.is_primary = False
    loc = EntityLocation(
        id=gen_uuid(), **{**data.model_dump(), "entity_type": data.entity_type.upper()})
    db.add(loc)
    await db.commit()
    return {"id": loc.id}


@router.put("/locations/{id}")
async def update_location(id: str, data: LocationIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    loc = await db.get(EntityLocation, id)
    if not loc:
        raise HTTPException(404, "Not found")
    for k, v in data.model_dump(exclude={"entity_type", "entity_id"}).items():
        setattr(loc, k, v)
    await db.commit()
    return {"success": True}


@router.delete("/locations/{id}")
async def delete_location(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    loc = await db.get(EntityLocation, id)
    if not loc:
        raise HTTPException(404, "Not found")
    loc.is_active = False
    await db.commit()
    return {"success": True}


# ── Preferred Products ─────────────────────────────────────────────────────

@router.get("/preferred-products/{customer_id}")
async def list_preferred_products(customer_id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    result = await db.execute(
        select(LeadPreferredProduct, Product)
        .outerjoin(Product, LeadPreferredProduct.product_id == Product.id)
        .where(LeadPreferredProduct.customer_id == customer_id, LeadPreferredProduct.is_active == True)
    )
    return [
        {
            "id": pp.id, "product_id": pp.product_id,
            "product_name": prod.name if prod else None,
            "product_description": pp.product_description,
            "target_price": pp.target_price,
            "estimated_monthly_qty": pp.estimated_monthly_qty,
            "notes": pp.notes,
        }
        for pp, prod in result.all()
    ]


@router.post("/preferred-products")
async def create_preferred_product(data: PreferredProductIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    pp = LeadPreferredProduct(id=gen_uuid(), **data.model_dump())
    db.add(pp)
    await db.commit()
    return {"id": pp.id}


@router.put("/preferred-products/{id}")
async def update_preferred_product(id: str, data: PreferredProductIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    pp = await db.get(LeadPreferredProduct, id)
    if not pp:
        raise HTTPException(404, "Not found")
    for k, v in data.model_dump(exclude={"customer_id"}).items():
        setattr(pp, k, v)
    await db.commit()
    return {"success": True}


@router.delete("/preferred-products/{id}")
async def delete_preferred_product(id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    pp = await db.get(LeadPreferredProduct, id)
    if not pp:
        raise HTTPException(404, "Not found")
    pp.is_active = False
    await db.commit()
    return {"success": True}


# ── Communication Log ──────────────────────────────────────────────────────

@router.get("/communications/{customer_id}")
async def list_communications(customer_id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    result = await db.execute(
        select(CommunicationLog)
        .where(CommunicationLog.customer_id == customer_id)
        .order_by(desc(CommunicationLog.communicated_at))
    )
    rows = result.scalars().all()
    return [
        {
            "id": r.id, "channel": r.channel, "direction": r.direction,
            "subject": r.subject, "summary": r.summary, "outcome": r.outcome,
            "communicated_at": str(r.communicated_at) if r.communicated_at else None,
            "logged_by": r.logged_by, "contact_id": r.contact_id,
        }
        for r in rows
    ]


@router.post("/communications")
async def log_communication(data: CommLogIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    comm_at = None
    if data.communicated_at:
        try:
            comm_at = datetime.datetime.fromisoformat(data.communicated_at)
        except Exception:
            comm_at = datetime.datetime.utcnow()
    else:
        comm_at = datetime.datetime.utcnow()

    log = CommunicationLog(
        id=gen_uuid(),
        customer_id=data.customer_id,
        contact_id=data.contact_id,
        channel=data.channel,
        direction=data.direction,
        subject=data.subject,
        summary=data.summary,
        outcome=data.outcome,
        communicated_at=comm_at,
        logged_by=user.get("email"),
        raw_content=data.raw_content,
    )
    db.add(log)
    await db.commit()
    return {"id": log.id}


# ── Follow-up Tasks ────────────────────────────────────────────────────────

@router.get("/followups")
async def list_followups(
    customer_id: Optional[str] = None,
    status: Optional[str] = "PENDING",
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    q = select(FollowUpTask).order_by(FollowUpTask.due_date)
    if customer_id:
        q = q.where(FollowUpTask.customer_id == customer_id)
    if status:
        q = q.where(FollowUpTask.status == status)
    result = await db.execute(q)
    rows = result.scalars().all()
    return [
        {
            "id": r.id, "customer_id": r.customer_id, "contact_id": r.contact_id,
            "workflow_type": r.workflow_type, "channel": r.channel,
            "subject": r.subject, "draft_content": r.draft_content,
            "due_date": str(r.due_date) if r.due_date else None,
            "followup_number": r.followup_number, "status": r.status,
            "notes": r.notes,
        }
        for r in rows
    ]


@router.post("/followups")
async def create_followup(data: FollowUpIn, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    due = None
    if data.due_date:
        try:
            due = datetime.date.fromisoformat(data.due_date)
        except Exception:
            pass
    task = FollowUpTask(
        id=gen_uuid(),
        customer_id=data.customer_id,
        contact_id=data.contact_id,
        workflow_type=data.workflow_type,
        channel=data.channel,
        subject=data.subject,
        draft_content=data.draft_content,
        due_date=due,
        followup_number=data.followup_number,
        status="PENDING",
    )
    db.add(task)
    await db.commit()
    return {"id": task.id}


@router.patch("/followups/{id}/status")
async def update_followup_status(id: str, status: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    task = await db.get(FollowUpTask, id)
    if not task:
        raise HTTPException(404, "Not found")
    task.status = status.upper()
    await db.commit()
    return {"id": id, "status": task.status}


# ── Research ───────────────────────────────────────────────────────────────

@router.get("/research/{customer_id}")
async def get_research(customer_id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(get_current_user)):
    customer = await db.get(Customer, customer_id)
    if not customer:
        raise HTTPException(404, "Not found")
    notes_result = await db.execute(
        select(ResearchNote)
        .where(ResearchNote.customer_id == customer_id)
        .order_by(desc(ResearchNote.researched_at))
    )
    notes = notes_result.scalars().all()
    return {
        "company_profile": customer.company_profile,
        "last_researched_at": customer.last_researched_at,
        "research_frequency": customer.research_frequency,
        "notes": [
            {"id": n.id, "source": n.source, "content": n.content,
             "researched_at": str(n.researched_at) if n.researched_at else None}
            for n in notes
        ],
    }


@router.post("/research/{customer_id}/run")
async def run_research(
    customer_id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Run internet research for a lead/customer using Tavily.
    Appends a timestamped note and refreshes the company profile summary.
    """
    customer = await db.get(Customer, customer_id)
    if not customer:
        raise HTTPException(404, "Not found")

    # Load existing notes for context
    notes_result = await db.execute(
        select(ResearchNote)
        .where(ResearchNote.customer_id == customer_id)
        .order_by(desc(ResearchNote.researched_at)).limit(5)
    )
    existing_notes = notes_result.scalars().all()

    # Tavily search
    try:
        from tavily import TavilyClient
        from app.core.config import settings
        tavily = TavilyClient(api_key=settings.TAVILY_API_KEY)
        search_query = f"{customer.name} company India packaging wooden pallets crates"
        search_result = tavily.search(query=search_query, max_results=5)
        raw_content = "\n\n".join(
            f"[{r.get('title', '')}] {r.get('content', '')}"
            for r in search_result.get("results", [])
        )
    except Exception as e:
        raw_content = f"Research unavailable: {str(e)}"

    # Append note
    now = datetime.datetime.utcnow()
    note = ResearchNote(
        id=gen_uuid(), customer_id=customer_id,
        source="web_search", content=raw_content, researched_at=now,
    )
    db.add(note)
    await db.flush()

    # Refresh company profile via LLM
    from app.agents.base_agent import get_llm
    from langchain_core.messages import HumanMessage, SystemMessage
    llm = get_llm(temperature=0.2)

    prev_notes_text = "\n---\n".join(
        f"[{n.researched_at}] {n.content[:500]}" for n in existing_notes
    ) if existing_notes else "No previous research."

    response = llm.invoke([
        SystemMessage(
            content="You are a business intelligence assistant for a wooden packaging company in India."),
        HumanMessage(content=f"""
Update the company profile for: {customer.name}

Previous profile:
{customer.company_profile or 'None yet.'}

Previous research notes:
{prev_notes_text}

Latest research:
{raw_content[:2000]}

Write a concise, updated company profile (3-5 sentences) covering:
- What the company does and their scale
- Their packaging needs and volumes if known
- Key contacts and decision makers if known
- Any relevant notes for our sales team
"""),
    ])

    customer.company_profile = response.content
    customer.last_researched_at = now.isoformat()
    await db.commit()

    return {
        "company_profile": customer.company_profile,
        "note_id": note.id,
        "researched_at": now.isoformat(),
    }
