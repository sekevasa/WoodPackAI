"""
Sales Orders, Production Jobs, Purchase Orders
"""
from sqlalchemy import String, Float, Integer, Boolean, ForeignKey, Text, Date, JSON
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.models.base_model import TimestampMixin, gen_uuid
import datetime


class SalesOrder(Base, TimestampMixin):
    __tablename__ = "sales_orders"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    order_number: Mapped[str] = mapped_column(
        String(50), unique=True, nullable=False)
    customer_id: Mapped[str] = mapped_column(
        ForeignKey("customers.id"), nullable=False, index=True)
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="INQUIRY", index=True)
    # INQUIRY, QUOTED, NEGOTIATION, CONFIRMED, IN_PRODUCTION, DELIVERED, CANCELLED

    inquiry_email_id: Mapped[str] = mapped_column(String(255), nullable=True)
    drawing_attachment_path: Mapped[str] = mapped_column(
        String(500), nullable=True)

    # Pricing
    material_cost: Mapped[float] = mapped_column(Float, nullable=True)
    labor_cost: Mapped[float] = mapped_column(Float, nullable=True)
    overhead_cost: Mapped[float] = mapped_column(Float, nullable=True)
    margin_amount: Mapped[float] = mapped_column(Float, nullable=True)
    total_quoted_price: Mapped[float] = mapped_column(Float, nullable=True)
    final_agreed_price: Mapped[float] = mapped_column(Float, nullable=True)

    # Dates
    inquiry_date: Mapped[datetime.date] = mapped_column(Date, nullable=True)
    quoted_date: Mapped[datetime.date] = mapped_column(Date, nullable=True)
    requested_delivery_date: Mapped[datetime.date] = mapped_column(
        Date, nullable=True)
    committed_delivery_date: Mapped[datetime.date] = mapped_column(
        Date, nullable=True)
    actual_delivery_date: Mapped[datetime.date] = mapped_column(
        Date, nullable=True)

    notes: Mapped[str] = mapped_column(Text, nullable=True)
    priority: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Lower number = higher priority. 0 = highest.

    customer: Mapped["Customer"] = relationship(back_populates="orders")
    line_items: Mapped[list["SalesOrderItem"]
                       ] = relationship(back_populates="order")
    production_jobs: Mapped[list["ProductionJob"]
                            ] = relationship(back_populates="sales_order")


class SalesOrderItem(Base, TimestampMixin):
    __tablename__ = "sales_order_items"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    order_id: Mapped[str] = mapped_column(
        ForeignKey("sales_orders.id"), nullable=False)
    product_id: Mapped[str] = mapped_column(
        ForeignKey("products.id"), nullable=False)
    bom_id: Mapped[str] = mapped_column(ForeignKey("boms.id"), nullable=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price: Mapped[float] = mapped_column(Float, nullable=True)
    line_total: Mapped[float] = mapped_column(Float, nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=True)

    order: Mapped["SalesOrder"] = relationship(back_populates="line_items")


class ProductionJob(Base, TimestampMixin):
    __tablename__ = "production_jobs"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    job_number: Mapped[str] = mapped_column(
        String(50), unique=True, nullable=False)
    sales_order_id: Mapped[str] = mapped_column(
        ForeignKey("sales_orders.id"), nullable=False, index=True)
    bom_id: Mapped[str] = mapped_column(ForeignKey("boms.id"), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="PLANNED")
    # PLANNED, MATERIAL_READY, IN_PROGRESS, SEASONING, COMPLETED, ON_HOLD

    planned_start_date: Mapped[datetime.date] = mapped_column(
        Date, nullable=True)
    planned_end_date: Mapped[datetime.date] = mapped_column(
        Date, nullable=True)
    actual_start_date: Mapped[datetime.date] = mapped_column(
        Date, nullable=True)
    actual_end_date: Mapped[datetime.date] = mapped_column(Date, nullable=True)

    # Cutting stock solver output stored as JSON
    cutting_plan: Mapped[dict] = mapped_column(JSON, nullable=True)
    estimated_material_usage: Mapped[dict] = mapped_column(JSON, nullable=True)

    notes: Mapped[str] = mapped_column(Text, nullable=True)

    sales_order: Mapped["SalesOrder"] = relationship(
        back_populates="production_jobs")
    operation_steps: Mapped[list["ProductionStep"]
                            ] = relationship(back_populates="job")


class ProductionStep(Base, TimestampMixin):
    __tablename__ = "production_steps"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    job_id: Mapped[str] = mapped_column(
        ForeignKey("production_jobs.id"), nullable=False)
    bom_operation_id: Mapped[str] = mapped_column(
        ForeignKey("bom_operations.id"), nullable=True)
    sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    operation_name: Mapped[str] = mapped_column(String(100), nullable=False)
    operation_type: Mapped[str] = mapped_column(String(50), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="PENDING", index=True)
    # PENDING, IN_PROGRESS, BLOCKED_SEASONING, COMPLETED

    planned_start: Mapped[datetime.datetime] = mapped_column(nullable=True)
    planned_end: Mapped[datetime.datetime] = mapped_column(nullable=True)
    actual_start: Mapped[datetime.datetime] = mapped_column(nullable=True)
    actual_end: Mapped[datetime.datetime] = mapped_column(nullable=True)

    machine_id: Mapped[str] = mapped_column(
        ForeignKey("machines.id"), nullable=True)
    worker_role_id: Mapped[str] = mapped_column(
        ForeignKey("worker_roles.id"), nullable=True)
    estimated_hours: Mapped[float] = mapped_column(Float, nullable=True)

    job: Mapped["ProductionJob"] = relationship(
        back_populates="operation_steps")


class PurchaseOrder(Base, TimestampMixin):
    __tablename__ = "purchase_orders"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    po_number: Mapped[str] = mapped_column(
        String(50), unique=True, nullable=False)
    supplier_id: Mapped[str] = mapped_column(
        ForeignKey("suppliers.id"), nullable=False)
    sales_order_id: Mapped[str] = mapped_column(
        ForeignKey("sales_orders.id"), nullable=True)
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="DRAFT")
    # DRAFT, PENDING_APPROVAL, SENT, ACKNOWLEDGED, DELIVERED, CANCELLED

    total_amount: Mapped[float] = mapped_column(Float, nullable=True)
    expected_delivery_date: Mapped[datetime.date] = mapped_column(
        Date, nullable=True)
    actual_delivery_date: Mapped[datetime.date] = mapped_column(
        Date, nullable=True)

    notes: Mapped[str] = mapped_column(Text, nullable=True)

    supplier: Mapped["Supplier"] = relationship(
        back_populates="purchase_orders")
    line_items: Mapped[list["PurchaseOrderItem"]
                       ] = relationship(back_populates="po")


class PurchaseOrderItem(Base, TimestampMixin):
    __tablename__ = "purchase_order_items"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    po_id: Mapped[str] = mapped_column(
        ForeignKey("purchase_orders.id"), nullable=False)
    material_id: Mapped[str] = mapped_column(
        ForeignKey("materials.id"), nullable=False)
    quantity: Mapped[float] = mapped_column(Float, nullable=False)
    unit: Mapped[str] = mapped_column(String(10), nullable=False)
    unit_price: Mapped[float] = mapped_column(Float, nullable=False)
    line_total: Mapped[float] = mapped_column(Float, nullable=True)
    # Specs
    species: Mapped[str] = mapped_column(String(100), nullable=True)
    grade: Mapped[str] = mapped_column(String(50), nullable=True)
    heat_treatment_required: Mapped[bool] = mapped_column(
        Boolean, default=False)
    dimensions_spec: Mapped[str] = mapped_column(String(255), nullable=True)

    po: Mapped["PurchaseOrder"] = relationship(back_populates="line_items")
