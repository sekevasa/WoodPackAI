"""
CRM models: Contacts, Locations, Lead/Customer extensions,
Communication log, Follow-up tasks, Research notes, Preferred products
"""
from sqlalchemy import String, Float, Integer, Boolean, ForeignKey, Text, JSON, Date
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.models.base_model import TimestampMixin, gen_uuid
import datetime


class ContactRole(Base, TimestampMixin):
    """Master list of contact roles — user-extensible via Master Data."""
    __tablename__ = "contact_roles"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    name: Mapped[str] = mapped_column(String(100), nullable=False, unique=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class Contact(Base, TimestampMixin):
    """
    A named contact person linked to a Customer, Lead (customer with entity_type=LEAD),
    or Supplier. Replaces the old single contact_person field.
    """
    __tablename__ = "contacts"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    # entity_type: CUSTOMER | SUPPLIER
    entity_type: Mapped[str] = mapped_column(String(20), nullable=False)
    entity_id: Mapped[str] = mapped_column(String, nullable=False, index=True)

    first_name: Mapped[str] = mapped_column(String(100), nullable=False)
    last_name: Mapped[str] = mapped_column(String(100), nullable=True)
    role: Mapped[str] = mapped_column(String(100), nullable=True)
    # e.g. Purchase Manager, MD/Owner, Accounts, Plant Manager
    email: Mapped[str] = mapped_column(String(255), nullable=True)
    phone: Mapped[str] = mapped_column(String(30), nullable=True)
    whatsapp: Mapped[str] = mapped_column(String(30), nullable=True)
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False)
    # primary → To, secondary → CC
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    notes: Mapped[str] = mapped_column(Text, nullable=True)


class EntityLocation(Base, TimestampMixin):
    """
    Full Indian address for a Customer/Lead or Supplier.
    Each entity can have multiple locations.
    location_type: COMMUNICATION | DELIVERY
    is_primary: True for the main address of that type
    """
    __tablename__ = "entity_locations"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    entity_type: Mapped[str] = mapped_column(String(20), nullable=False)
    entity_id: Mapped[str] = mapped_column(String, nullable=False, index=True)

    location_type: Mapped[str] = mapped_column(String(20), nullable=False)
    # COMMUNICATION | DELIVERY
    label: Mapped[str] = mapped_column(String(100), nullable=True)
    # e.g. "Head Office", "Warehouse 2"
    address_line1: Mapped[str] = mapped_column(String(255), nullable=True)
    address_line2: Mapped[str] = mapped_column(String(255), nullable=True)
    city: Mapped[str] = mapped_column(String(100), nullable=True)
    state: Mapped[str] = mapped_column(String(100), nullable=True)
    pincode: Mapped[str] = mapped_column(String(10), nullable=True)
    country: Mapped[str] = mapped_column(
        String(50), nullable=False, default="India")
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class LeadPreferredProduct(Base, TimestampMixin):
    """Structured preferred product + target price for a lead/customer."""
    __tablename__ = "lead_preferred_products"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    customer_id: Mapped[str] = mapped_column(
        ForeignKey("customers.id"), nullable=False, index=True)
    product_id: Mapped[str] = mapped_column(
        ForeignKey("products.id"), nullable=True)
    product_description: Mapped[str] = mapped_column(
        String(255), nullable=True)
    # free text if product not in master
    target_price: Mapped[float] = mapped_column(Float, nullable=True)
    # ₹ per unit
    estimated_monthly_qty: Mapped[int] = mapped_column(
        Integer, nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class ResearchNote(Base, TimestampMixin):
    """Timestamped research notes appended per research run."""
    __tablename__ = "research_notes"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    customer_id: Mapped[str] = mapped_column(
        ForeignKey("customers.id"), nullable=False, index=True)
    source: Mapped[str] = mapped_column(String(50), nullable=True)
    # web_search | manual | agent_chat
    content: Mapped[str] = mapped_column(Text, nullable=False)
    researched_at: Mapped[datetime.datetime] = mapped_column(nullable=True)


class CommunicationLog(Base, TimestampMixin):
    """
    Log of all communications with a lead/customer.
    channel: EMAIL | WHATSAPP | PHONE | MEETING | OTHER
    """
    __tablename__ = "communication_logs"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    customer_id: Mapped[str] = mapped_column(
        ForeignKey("customers.id"), nullable=False, index=True)
    contact_id: Mapped[str] = mapped_column(
        ForeignKey("contacts.id"), nullable=True)
    channel: Mapped[str] = mapped_column(String(20), nullable=False)
    direction: Mapped[str] = mapped_column(
        String(10), nullable=False, default="OUTBOUND")
    # INBOUND | OUTBOUND
    subject: Mapped[str] = mapped_column(String(255), nullable=True)
    summary: Mapped[str] = mapped_column(Text, nullable=True)
    outcome: Mapped[str] = mapped_column(String(50), nullable=True)
    # INTERESTED | NOT_INTERESTED | FOLLOW_UP | QUOTE_REQUESTED | CONVERTED | NO_RESPONSE
    communicated_at: Mapped[datetime.datetime] = mapped_column(nullable=True)
    logged_by: Mapped[str] = mapped_column(String(255), nullable=True)
    # email of user who logged it
    thread_id: Mapped[str] = mapped_column(
        ForeignKey("agent_threads.id"), nullable=True)
    # linked agent thread if applicable
    raw_content: Mapped[str] = mapped_column(Text, nullable=True)
    # full email body / WhatsApp message


class FollowUpTask(Base, TimestampMixin):
    """
    Scheduled follow-up task with a draft message for human approval.
    status: PENDING | APPROVED | SENT | SKIPPED | CANCELLED
    """
    __tablename__ = "followup_tasks"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    customer_id: Mapped[str] = mapped_column(
        ForeignKey("customers.id"), nullable=False, index=True)
    contact_id: Mapped[str] = mapped_column(
        ForeignKey("contacts.id"), nullable=True)
    workflow_type: Mapped[str] = mapped_column(String(50), nullable=False)
    # OUTBOUND_TARGET | INBOUND_SALES | GENERAL
    channel: Mapped[str] = mapped_column(
        String(20), nullable=False, default="EMAIL")
    subject: Mapped[str] = mapped_column(String(255), nullable=True)
    draft_content: Mapped[str] = mapped_column(Text, nullable=True)
    due_date: Mapped[datetime.date] = mapped_column(Date, nullable=True)
    followup_number: Mapped[int] = mapped_column(
        Integer, nullable=False, default=1)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="PENDING")
    notes: Mapped[str] = mapped_column(Text, nullable=True)
    approval_id: Mapped[str] = mapped_column(
        ForeignKey("approval_requests.id"), nullable=True)
