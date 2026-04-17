"""
Inventory models: current stock, seasoning batches, wastage log
"""
from sqlalchemy import String, Float, ForeignKey, Text, Date
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.models.base_model import TimestampMixin, gen_uuid
import datetime


class Inventory(Base, TimestampMixin):
    __tablename__ = "inventory"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    material_id: Mapped[str] = mapped_column(
        ForeignKey("materials.id"), nullable=False)
    quantity_available: Mapped[float] = mapped_column(
        Float, nullable=False, default=0.0)
    quantity_reserved: Mapped[float] = mapped_column(
        Float, nullable=False, default=0.0)
    quantity_in_seasoning: Mapped[float] = mapped_column(
        Float, nullable=False, default=0.0)
    quantity_projected: Mapped[float] = mapped_column(
        Float, nullable=False, default=0.0)
    # Expected output from approved conversion orders (not yet physically available)
    bom_classification: Mapped[str] = mapped_column(
        String(20), nullable=True)
    # BOM_SIZE (matches a BOM target), MATERIAL (can be cut to BOM), SCRAP (unusable), null = unclassified
    unit: Mapped[str] = mapped_column(String(10), nullable=False)
    location: Mapped[str] = mapped_column(String(100), nullable=True)
    last_synced_at: Mapped[datetime.datetime] = mapped_column(nullable=True)

    material: Mapped["Material"] = relationship(back_populates="inventory")

    @property
    def quantity_free(self) -> float:
        return self.quantity_available - self.quantity_reserved


class SeasoningBatch(Base, TimestampMixin):
    __tablename__ = "seasoning_batches"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    batch_name: Mapped[str] = mapped_column(String(100), nullable=False)
    material_id: Mapped[str] = mapped_column(
        ForeignKey("materials.id"), nullable=False)
    quantity: Mapped[float] = mapped_column(Float, nullable=False)
    unit: Mapped[str] = mapped_column(String(10), nullable=False)
    start_date: Mapped[datetime.date] = mapped_column(Date, nullable=False)
    expected_end_date: Mapped[datetime.date] = mapped_column(
        Date, nullable=False)
    actual_end_date: Mapped[datetime.date] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="IN_PROGRESS")
    # IN_PROGRESS, COMPLETED, CANCELLED
    linked_order_id: Mapped[str] = mapped_column(String, nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=True)


class WastageLog(Base, TimestampMixin):
    """
    Records material wastage per production job.
    Wastage types:
      SAWDUST   — fine dust from cutting/planing (CFT equivalent)
      END_BITS  — short offcuts too small to reuse (CFT)
      DEFECT    — pieces rejected due to knots/cracks (CFT)
      OTHER     — any other unaccounted loss
    """
    __tablename__ = "wastage_logs"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    production_job_id: Mapped[str] = mapped_column(
        ForeignKey("production_jobs.id"), nullable=True)
    material_id: Mapped[str] = mapped_column(
        ForeignKey("materials.id"), nullable=True)
    wastage_type: Mapped[str] = mapped_column(
        # SAWDUST, END_BITS, DEFECT, OTHER, SUSPENSE_WRITEOFF
        String(20), nullable=False)
    quantity_cft: Mapped[float] = mapped_column(Float, nullable=False)
    log_date: Mapped[datetime.date] = mapped_column(
        Date, nullable=False, default=datetime.date.today, index=True)
    notes: Mapped[str] = mapped_column(Text, nullable=True)
    logged_by: Mapped[str] = mapped_column(String(100), nullable=True)
