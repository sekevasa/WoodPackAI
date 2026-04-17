"""
Pricing models: Species master, Customer-Product Mappings, Pricing Configs, Cost per CFT.
"""
from sqlalchemy import String, Float, Boolean, ForeignKey, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base
from app.models.base_model import TimestampMixin, gen_uuid


class Species(Base, TimestampMixin):
    __tablename__ = "species"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    wood_code: Mapped[str] = mapped_column(
        String(4), nullable=False, unique=True)
    common_name: Mapped[str] = mapped_column(String(100), nullable=False)
    scientific_name: Mapped[str] = mapped_column(String(200), nullable=True)
    cost_per_unit_nt: Mapped[float] = mapped_column(Float, default=0.0)
    cost_per_unit_ht: Mapped[float] = mapped_column(Float, default=0.0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class CustomerProductMapping(Base, TimestampMixin):
    __tablename__ = "customer_product_mappings"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    customer_id: Mapped[str] = mapped_column(
        String, ForeignKey("customers.id"), nullable=False)
    product_id: Mapped[str] = mapped_column(
        String, ForeignKey("products.id"), nullable=False)
    delivery_bom_id: Mapped[str] = mapped_column(
        String, ForeignKey("boms.id"), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    # Partial unique index (WHERE is_active = TRUE) is created via raw DDL migration


class PricingConfig(Base, TimestampMixin):
    __tablename__ = "pricing_configs"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    mapping_id: Mapped[str] = mapped_column(String, ForeignKey(
        "customer_product_mappings.id"), nullable=False, unique=True)
    delivery_charge: Mapped[float] = mapped_column(Float, default=0.0)
    handling_charge: Mapped[float] = mapped_column(Float, default=0.0)
    overhead_rs: Mapped[float] = mapped_column(Float, default=0.0)
    profit_pct: Mapped[float] = mapped_column(Float, default=0.0)


class CostPerCFT(Base, TimestampMixin):
    __tablename__ = "cost_per_cft"
    __table_args__ = (
        UniqueConstraint("pricing_config_id", "wood_code",
                         "ht_nt", name="uq_cost_per_cft"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    pricing_config_id: Mapped[str] = mapped_column(
        String, ForeignKey("pricing_configs.id"), nullable=False)
    wood_code: Mapped[str] = mapped_column(String(4), nullable=False)
    ht_nt: Mapped[str] = mapped_column(
        String(2), nullable=False)  # 'HT' or 'NT'
    machining_cost_per_cft: Mapped[float] = mapped_column(Float, default=0.0)
    fixed_overhead_per_cft: Mapped[float] = mapped_column(Float, default=0.0)
