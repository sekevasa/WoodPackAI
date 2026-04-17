"""
Conversion Order models — transforms raw stock into BOM-ready material.

Lifecycle:
  OPEN → IN_PROGRESS → COMPLETED / CANCELLED

On creation (OPEN):
  - Input inventory lots are blocked (quantity_reserved += blocked_qty)
  - Output BOM materials are added to quantity_projected on Inventory
  - Customer orders with dependency are linked

On step completion:
  - Output BOM pieces move from quantity_projected → quantity_available
  - Scrap is NOT added to inventory
  - Production loss is logged

On COMPLETED:
  - All steps done, input fully consumed, output fully realized
"""
from sqlalchemy import String, Float, Integer, Boolean, ForeignKey, Text, JSON, Date
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base
from app.models.base_model import TimestampMixin, gen_uuid
import datetime


class ConversionOrder(Base, TimestampMixin):
    __tablename__ = "conversion_orders"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    order_number: Mapped[str] = mapped_column(
        String(50), unique=True, nullable=False)
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="OPEN")
    # OPEN | IN_PROGRESS | COMPLETED | CANCELLED
    scenario_id: Mapped[str] = mapped_column(String(30), nullable=True)
    # which scenario was selected (min_ops / min_waste / balanced / manual)
    source: Mapped[str] = mapped_column(
        String(20), nullable=False, default="SYSTEM")
    # SYSTEM (from holistic planner) | MANUAL (user-created)
    planning_horizon_days: Mapped[int] = mapped_column(Integer, nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=True)
    approved_by: Mapped[str] = mapped_column(String(255), nullable=True)
    approved_at: Mapped[datetime.datetime] = mapped_column(nullable=True)
    completed_at: Mapped[datetime.datetime] = mapped_column(nullable=True)
    # Aggregate metrics (computed on creation)
    total_input_cft: Mapped[float] = mapped_column(Float, default=0.0)
    total_output_cft: Mapped[float] = mapped_column(Float, default=0.0)
    total_kerf_waste_cft: Mapped[float] = mapped_column(Float, default=0.0)
    total_size_waste_cft: Mapped[float] = mapped_column(Float, default=0.0)
    total_waste_pct: Mapped[float] = mapped_column(Float, default=0.0)
    total_operations: Mapped[int] = mapped_column(Integer, default=0)
    # Configurable kerf blade width (mm) — default 3mm
    kerf_mm: Mapped[float] = mapped_column(Float, default=3.0)


class ConversionInputLot(Base, TimestampMixin):
    """An inventory lot consumed by a conversion order."""
    __tablename__ = "conversion_input_lots"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    conversion_order_id: Mapped[str] = mapped_column(
        ForeignKey("conversion_orders.id"), nullable=False, index=True)
    inventory_id: Mapped[str] = mapped_column(
        ForeignKey("inventory.id"), nullable=True)
    material_id: Mapped[str] = mapped_column(
        ForeignKey("materials.id"), nullable=True)
    material_name: Mapped[str] = mapped_column(String(255), nullable=False)
    length_mm: Mapped[float] = mapped_column(Float, nullable=True)
    width_mm: Mapped[float] = mapped_column(Float, nullable=True)
    thickness_mm: Mapped[float] = mapped_column(Float, nullable=True)
    qty_pcs: Mapped[int] = mapped_column(Integer, default=1)
    qty_cft: Mapped[float] = mapped_column(Float, nullable=False)
    blocked: Mapped[bool] = mapped_column(Boolean, default=False)
    # True once order is created (OPEN) — inventory is reserved


class ConversionStep(Base, TimestampMixin):
    """One processing step in a conversion order.

    Reconciliation invariant:
        input_cft == output_cft + kerf_loss_cft + size_waste_cft
    """
    __tablename__ = "conversion_steps"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    conversion_order_id: Mapped[str] = mapped_column(
        ForeignKey("conversion_orders.id"), nullable=False, index=True)
    input_lot_id: Mapped[str] = mapped_column(
        ForeignKey("conversion_input_lots.id"), nullable=True)
    sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    operation: Mapped[str] = mapped_column(String(30), nullable=False)
    # HT | CUT_LENGTH | CUT_WIDTH | CUT_THICKNESS | PLANE
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="PENDING")
    # PENDING | IN_PROGRESS | COMPLETED | SKIPPED
    # Input dimensions (before this step)
    input_length_mm: Mapped[float] = mapped_column(Float, nullable=True)
    input_width_mm: Mapped[float] = mapped_column(Float, nullable=True)
    input_thickness_mm: Mapped[float] = mapped_column(Float, nullable=True)
    input_qty: Mapped[int] = mapped_column(Integer, default=1)
    # Planned CFT in/out for this step (reconciliation)
    input_cft: Mapped[float] = mapped_column(Float, default=0.0)
    output_cft: Mapped[float] = mapped_column(Float, default=0.0)
    # Number of cuts made in this operation (used as kerf multiplier)
    num_cuts: Mapped[int] = mapped_column(Integer, default=0)
    # Kerf loss at this step = num_cuts * kerf_mm blade loss in CFT
    kerf_loss_cft: Mapped[float] = mapped_column(Float, default=0.0)
    # Size waste at this step (offcuts too small for BOM)
    size_waste_cft: Mapped[float] = mapped_column(Float, default=0.0)
    # Kerf blade width used (mm), configurable per order
    kerf_mm: Mapped[float] = mapped_column(Float, default=3.0)
    # Completed tracking
    completed_at: Mapped[datetime.datetime] = mapped_column(nullable=True)
    completed_by: Mapped[str] = mapped_column(String(255), nullable=True)
    actual_loss_cft: Mapped[float] = mapped_column(Float, default=0.0)
    # production loss reported by user (breakage/knots)
    actual_input_cft: Mapped[float] = mapped_column(Float, nullable=True)
    actual_output_cft: Mapped[float] = mapped_column(Float, nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=True)


class ConversionOutputPiece(Base, TimestampMixin):
    """One output piece from a conversion step."""
    __tablename__ = "conversion_output_pieces"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    conversion_order_id: Mapped[str] = mapped_column(
        ForeignKey("conversion_orders.id"), nullable=False, index=True)
    step_id: Mapped[str] = mapped_column(
        ForeignKey("conversion_steps.id"), nullable=True)
    input_lot_id: Mapped[str] = mapped_column(
        ForeignKey("conversion_input_lots.id"), nullable=True)
    # Output dimensions
    length_mm: Mapped[float] = mapped_column(Float, nullable=False)
    width_mm: Mapped[float] = mapped_column(Float, nullable=False)
    thickness_mm: Mapped[float] = mapped_column(Float, nullable=False)
    qty: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    # Classification
    classification: Mapped[str] = mapped_column(String(20), nullable=False)
    # BOM_SIZE | MATERIAL | SCRAP | RAW (intermediate, feeds next step)
    tag: Mapped[str] = mapped_column(String(30), nullable=True)
    # Tag label: "Raw" (intermediate), "BOM_SIZE", "SCRAP" — display hint
    bom_piece_key: Mapped[str] = mapped_column(String(255), nullable=True)
    # which BOM target this matches (if BOM_SIZE)
    heat_treated: Mapped[bool] = mapped_column(Boolean, default=False)
    # Volume
    volume_cft: Mapped[float] = mapped_column(Float, default=0.0)
    # Inventory tracking
    added_to_inventory: Mapped[bool] = mapped_column(Boolean, default=False)
    # True once moved to qty_available
    inventory_id: Mapped[str] = mapped_column(String, nullable=True)
    # linked inventory record if added
    # User can reduce qty on completion
    actual_qty: Mapped[int] = mapped_column(Integer, nullable=True)
    # null = same as planned qty


class ConversionOrderDependency(Base, TimestampMixin):
    """Links a customer order to a conversion order it depends on."""
    __tablename__ = "conversion_order_dependencies"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    conversion_order_id: Mapped[str] = mapped_column(
        ForeignKey("conversion_orders.id"), nullable=False, index=True)
    sales_order_id: Mapped[str] = mapped_column(
        ForeignKey("sales_orders.id"), nullable=False, index=True)
    bom_piece_key: Mapped[str] = mapped_column(String(255), nullable=True)
    # which BOM material this dependency is for
    qty_needed: Mapped[int] = mapped_column(Integer, default=0)
    fulfilled: Mapped[bool] = mapped_column(Boolean, default=False)
