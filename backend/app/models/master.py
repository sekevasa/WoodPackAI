"""
Master data models: Customers, Suppliers, Materials, Machines, Workers, Products, BoM
"""
from sqlalchemy import String, Float, Integer, Boolean, ForeignKey, Text, JSON
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.models.base_model import TimestampMixin, gen_uuid


class Customer(Base, TimestampMixin):
    __tablename__ = "customers"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    gst_number: Mapped[str] = mapped_column(String(20), nullable=True)
    email: Mapped[str] = mapped_column(String(255), nullable=True)
    # kept for backward compat — primary contact email
    phone: Mapped[str] = mapped_column(String(20), nullable=True)
    address: Mapped[str] = mapped_column(Text, nullable=True)
    # legacy — migrated to EntityLocation
    contact_person: Mapped[str] = mapped_column(String(255), nullable=True)
    # legacy — migrated to Contact
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    # Lead/Customer lifecycle
    entity_type: Mapped[str] = mapped_column(
        String(20), nullable=False, default="CUSTOMER")
    # LEAD | CUSTOMER
    lead_status: Mapped[str] = mapped_column(
        String(30), nullable=True)
    # ACTIVE | INACTIVE | CONVERTED (for leads)
    current_supplier: Mapped[str] = mapped_column(String(255), nullable=True)
    annual_spend_estimate: Mapped[float] = mapped_column(Float, nullable=True)
    # ₹ per year

    # Research
    company_profile: Mapped[str] = mapped_column(Text, nullable=True)
    # LLM-maintained summary
    last_researched_at: Mapped[str] = mapped_column(String, nullable=True)
    research_frequency: Mapped[str] = mapped_column(
        String(20), nullable=True, default="MONTHLY")
    # MONTHLY | QUARTERLY

    # Follow-up config
    followup_frequency_days: Mapped[int] = mapped_column(
        Integer, nullable=True, default=7)
    max_followups: Mapped[int] = mapped_column(
        Integer, nullable=True, default=3)

    orders: Mapped[list["SalesOrder"]] = relationship(
        back_populates="customer")


class Supplier(Base, TimestampMixin):
    __tablename__ = "suppliers"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    gst_number: Mapped[str] = mapped_column(String(20), nullable=True)
    email: Mapped[str] = mapped_column(String(255), nullable=True)
    phone: Mapped[str] = mapped_column(String(20), nullable=True)
    address: Mapped[str] = mapped_column(Text, nullable=True)
    contact_person: Mapped[str] = mapped_column(String(255), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    is_preferred: Mapped[bool] = mapped_column(Boolean, default=False)

    material_mappings: Mapped[list["SupplierMaterial"]
                              ] = relationship(back_populates="supplier")
    purchase_orders: Mapped[list["PurchaseOrder"]
                            ] = relationship(back_populates="supplier")


class Material(Base, TimestampMixin):
    __tablename__ = "materials"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    species: Mapped[str] = mapped_column(
        String(100), nullable=True)   # e.g. Teak, Pine
    grade: Mapped[str] = mapped_column(String(50), nullable=True)
    unit: Mapped[str] = mapped_column(
        String(10), nullable=False)       # CFT, CBM, SQFT, NOS
    material_type: Mapped[str] = mapped_column(
        # LOG, TIMBER, PLYWOOD, HARDWARE, CONSUMABLE
        String(50), nullable=False)
    # Dimensions — LOG uses circumference_mm + length_mm; TIMBER/PLYWOOD use L×W×T
    length_mm: Mapped[float] = mapped_column(Float, nullable=True)
    width_mm: Mapped[float] = mapped_column(Float, nullable=True)
    thickness_mm: Mapped[float] = mapped_column(Float, nullable=True)
    circumference_mm: Mapped[float] = mapped_column(
        Float, nullable=True)  # LOG only
    cost_per_unit: Mapped[float] = mapped_column(
        Float, nullable=False, default=0.0)
    heat_treated: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    inventory: Mapped[list["Inventory"]] = relationship(
        back_populates="material")
    supplier_mappings: Mapped[list["SupplierMaterial"]
                              ] = relationship(back_populates="material")
    bom_items: Mapped[list["BOMItem"]] = relationship(
        back_populates="material")


class SupplierMaterial(Base, TimestampMixin):
    __tablename__ = "supplier_materials"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    supplier_id: Mapped[str] = mapped_column(
        ForeignKey("suppliers.id"), nullable=False)
    material_id: Mapped[str] = mapped_column(
        ForeignKey("materials.id"), nullable=False)
    unit_price: Mapped[float] = mapped_column(Float, nullable=False)
    lead_time_days: Mapped[int] = mapped_column(
        Integer, nullable=False, default=7)
    min_order_qty: Mapped[float] = mapped_column(Float, nullable=True)
    heat_treatment_available: Mapped[bool] = mapped_column(
        Boolean, default=False)
    notes: Mapped[str] = mapped_column(Text, nullable=True)

    supplier: Mapped["Supplier"] = relationship(
        back_populates="material_mappings")
    material: Mapped["Material"] = relationship(
        back_populates="supplier_mappings")


class Machine(Base, TimestampMixin):
    __tablename__ = "machines"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    # SAW, PLANER, NAILER etc.
    machine_type: Mapped[str] = mapped_column(String(100), nullable=False)
    capacity_hours_per_day: Mapped[float] = mapped_column(
        Float, nullable=False, default=8.0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    notes: Mapped[str] = mapped_column(Text, nullable=True)


class WorkerRole(Base, TimestampMixin):
    __tablename__ = "worker_roles"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    role_name: Mapped[str] = mapped_column(String(100), nullable=False)
    count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    hours_per_day: Mapped[float] = mapped_column(
        Float, nullable=False, default=9.0)
    cost_per_hour: Mapped[float] = mapped_column(
        Float, nullable=False, default=0.0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class Product(Base, TimestampMixin):
    __tablename__ = "products"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    product_type: Mapped[str] = mapped_column(
        String(50), nullable=False)  # PALLET, CRATE, CUSTOM
    description: Mapped[str] = mapped_column(Text, nullable=True)
    base_price: Mapped[float] = mapped_column(
        Float, nullable=False, default=0.0)
    overhead_pct: Mapped[float] = mapped_column(
        Float, nullable=False, default=15.0)
    margin_pct: Mapped[float] = mapped_column(
        Float, nullable=False, default=20.0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    boms: Mapped[list["BOM"]] = relationship(back_populates="product")


class BOM(Base, TimestampMixin):
    __tablename__ = "boms"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    product_id: Mapped[str] = mapped_column(
        ForeignKey("products.id"), nullable=False)
    version: Mapped[str] = mapped_column(
        String(20), nullable=False, default="1.0")
    is_custom: Mapped[bool] = mapped_column(Boolean, default=False)
    customer_drawing_ref: Mapped[str] = mapped_column(
        String(255), nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    product: Mapped["Product"] = relationship(back_populates="boms")
    items: Mapped[list["BOMItem"]] = relationship(back_populates="bom")
    operations: Mapped[list["BOMOperation"]
                       ] = relationship(back_populates="bom")


class BOMItem(Base, TimestampMixin):
    __tablename__ = "bom_items"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    bom_id: Mapped[str] = mapped_column(ForeignKey("boms.id"), nullable=False)
    material_id: Mapped[str] = mapped_column(
        ForeignKey("materials.id"), nullable=False)
    quantity: Mapped[float] = mapped_column(Float, nullable=False)
    unit: Mapped[str] = mapped_column(String(10), nullable=False)
    # Required dimensions for cutting stock
    req_length_mm: Mapped[float] = mapped_column(Float, nullable=True)
    req_width_mm: Mapped[float] = mapped_column(Float, nullable=True)
    req_thickness_mm: Mapped[float] = mapped_column(Float, nullable=True)
    tolerance_pct: Mapped[float] = mapped_column(
        Float, nullable=True, default=2.0)
    notes: Mapped[str] = mapped_column(Text, nullable=True)

    bom: Mapped["BOM"] = relationship(back_populates="items")
    material: Mapped["Material"] = relationship(back_populates="bom_items")


class BOMOperation(Base, TimestampMixin):
    __tablename__ = "bom_operations"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    bom_id: Mapped[str] = mapped_column(ForeignKey("boms.id"), nullable=False)
    sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    operation_name: Mapped[str] = mapped_column(String(100), nullable=False)
    # CUTTING, SEASONING, PLANING, HEAT_STAMPING, NAILING, ASSEMBLY, QC
    operation_type: Mapped[str] = mapped_column(String(50), nullable=False)
    machine_type_required: Mapped[str] = mapped_column(
        String(100), nullable=True)
    worker_role_required: Mapped[str] = mapped_column(
        String(100), nullable=True)
    time_per_unit_hours: Mapped[float] = mapped_column(Float, nullable=False)
    is_seasoning: Mapped[bool] = mapped_column(Boolean, default=False)
    seasoning_days: Mapped[int] = mapped_column(
        Integer, nullable=True)  # if is_seasoning
    notes: Mapped[str] = mapped_column(Text, nullable=True)

    bom: Mapped["BOM"] = relationship(back_populates="operations")
