"""
Inventory Order models: InventoryOrder, InventoryOrderItem, ItemSuspense, SuspenseAction.
These are warehouse-facing timber purchase orders, separate from the agent-driven PurchaseOrders.
"""
import datetime
from sqlalchemy import String, Float, Integer, Boolean, ForeignKey, Text, Date
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base
from app.models.base_model import TimestampMixin, gen_uuid


class InventoryOrder(Base, TimestampMixin):
    __tablename__ = "inventory_orders"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    order_number: Mapped[str] = mapped_column(
        String(50), nullable=False, unique=True)
    supplier_ref: Mapped[str] = mapped_column(String(255), nullable=True)
    order_date: Mapped[datetime.date] = mapped_column(Date, nullable=False)
    expected_delivery_date: Mapped[datetime.date] = mapped_column(
        Date, nullable=True)
    # DRAFT, ORDERED, PARTIALLY_RECEIVED, RECEIVED, CANCELLED
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="DRAFT")
    notes: Mapped[str] = mapped_column(Text, nullable=True)


class InventoryOrderItem(Base, TimestampMixin):
    __tablename__ = "inventory_order_items"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    order_id: Mapped[str] = mapped_column(
        String, ForeignKey("inventory_orders.id"), nullable=False)
    wood_code: Mapped[str] = mapped_column(String(4), nullable=False)
    length_mm: Mapped[float] = mapped_column(Float, nullable=False)
    width_mm: Mapped[float] = mapped_column(Float, nullable=False)
    thickness_mm: Mapped[float] = mapped_column(Float, nullable=False)
    ht_nt: Mapped[str] = mapped_column(
        String(2), nullable=False)  # 'HT' or 'NT'
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    ordered_cft: Mapped[float] = mapped_column(
        Float, nullable=False)  # computed on insert
    received_cft: Mapped[float] = mapped_column(Float, nullable=True)
    received_quantity: Mapped[int] = mapped_column(Integer, nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=True)


class ItemSuspense(Base, TimestampMixin):
    __tablename__ = "item_suspense"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    order_item_id: Mapped[str] = mapped_column(
        String, ForeignKey("inventory_order_items.id"), nullable=False)
    order_id: Mapped[str] = mapped_column(
        String, ForeignKey("inventory_orders.id"), nullable=False)
    wood_code: Mapped[str] = mapped_column(String(4), nullable=False)
    ht_nt: Mapped[str] = mapped_column(String(2), nullable=False)
    ordered_cft: Mapped[float] = mapped_column(Float, nullable=False)
    received_cft: Mapped[float] = mapped_column(Float, nullable=False)
    cft_difference: Mapped[float] = mapped_column(
        Float, nullable=False)  # ordered - received
    # OPEN, WRITTEN_OFF, RESOLVED
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="OPEN")


class SuspenseAction(Base, TimestampMixin):
    __tablename__ = "suspense_actions"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    suspense_id: Mapped[str] = mapped_column(
        String, ForeignKey("item_suspense.id"), nullable=False)
    action_type: Mapped[str] = mapped_column(
        # WRITE_OFF, ACTION_TAKEN, or PARTIAL_RECEIPT
        String(20), nullable=False)
    action_date: Mapped[datetime.date] = mapped_column(Date, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    actioned_by: Mapped[str] = mapped_column(String(100), nullable=False)
    received_quantity: Mapped[int] = mapped_column(Integer, nullable=True)
    cft_added: Mapped[float] = mapped_column(Float, nullable=True)
