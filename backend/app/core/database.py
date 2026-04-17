from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase
from app.core.config import settings


engine = create_async_engine(settings.DATABASE_URL, echo=settings.DEBUG)
AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncSession:
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()


async def init_db():
    async with engine.begin() as conn:
        from app.models import all_models  # noqa - ensures models are registered
        await conn.run_sync(Base.metadata.create_all)
        # Additive migrations — safe to run repeatedly (IF NOT EXISTS / ignored on error)
        migrations = [
            "ALTER TABLE species ADD COLUMN IF NOT EXISTS cost_per_unit_nt FLOAT DEFAULT 0.0",
            "ALTER TABLE species ADD COLUMN IF NOT EXISTS cost_per_unit_ht FLOAT DEFAULT 0.0",
            "ALTER TABLE pricing_configs ADD COLUMN IF NOT EXISTS overhead_pct FLOAT DEFAULT 0.0",
            "ALTER TABLE pricing_configs ADD COLUMN IF NOT EXISTS overhead_rs FLOAT DEFAULT 0.0",
            "ALTER TABLE materials ADD COLUMN IF NOT EXISTS circumference_mm FLOAT",
            "ALTER TABLE agent_knowledge ADD COLUMN IF NOT EXISTS source VARCHAR(30) DEFAULT 'human'",
            # Customer CRM extensions
            "ALTER TABLE customers ADD COLUMN IF NOT EXISTS entity_type VARCHAR(20) DEFAULT 'CUSTOMER'",
            "ALTER TABLE customers ADD COLUMN IF NOT EXISTS lead_status VARCHAR(30)",
            "ALTER TABLE customers ADD COLUMN IF NOT EXISTS current_supplier VARCHAR(255)",
            "ALTER TABLE customers ADD COLUMN IF NOT EXISTS annual_spend_estimate FLOAT",
            "ALTER TABLE customers ADD COLUMN IF NOT EXISTS company_profile TEXT",
            "ALTER TABLE customers ADD COLUMN IF NOT EXISTS last_researched_at VARCHAR(50)",
            "ALTER TABLE customers ADD COLUMN IF NOT EXISTS research_frequency VARCHAR(20) DEFAULT 'MONTHLY'",
            "ALTER TABLE customers ADD COLUMN IF NOT EXISTS followup_frequency_days INTEGER DEFAULT 7",
            "ALTER TABLE customers ADD COLUMN IF NOT EXISTS max_followups INTEGER DEFAULT 3",
            "ALTER TABLE inventory ADD COLUMN IF NOT EXISTS quantity_projected FLOAT DEFAULT 0.0",
            "ALTER TABLE inventory ADD COLUMN IF NOT EXISTS bom_classification VARCHAR(20)",
            # Conversion order detailed processing plan columns
            "ALTER TABLE conversion_orders ADD COLUMN IF NOT EXISTS kerf_mm FLOAT DEFAULT 3.0",
            "ALTER TABLE conversion_input_lots ADD COLUMN IF NOT EXISTS qty_pcs INTEGER DEFAULT 1",
            "ALTER TABLE conversion_steps ADD COLUMN IF NOT EXISTS input_cft FLOAT DEFAULT 0.0",
            "ALTER TABLE conversion_steps ADD COLUMN IF NOT EXISTS output_cft FLOAT DEFAULT 0.0",
            "ALTER TABLE conversion_steps ADD COLUMN IF NOT EXISTS num_cuts INTEGER DEFAULT 0",
            "ALTER TABLE conversion_steps ADD COLUMN IF NOT EXISTS size_waste_cft FLOAT DEFAULT 0.0",
            "ALTER TABLE conversion_steps ADD COLUMN IF NOT EXISTS kerf_mm FLOAT DEFAULT 3.0",
            "ALTER TABLE conversion_steps ADD COLUMN IF NOT EXISTS actual_input_cft FLOAT",
            "ALTER TABLE conversion_steps ADD COLUMN IF NOT EXISTS actual_output_cft FLOAT",
            "ALTER TABLE conversion_output_pieces ADD COLUMN IF NOT EXISTS tag VARCHAR(30)",
            # Migrate DRAFT/APPROVED conversion orders to OPEN
            "UPDATE conversion_orders SET status = 'OPEN' WHERE status IN ('DRAFT', 'APPROVED')",
        ]
        for sql in migrations:
            try:
                await conn.execute(__import__('sqlalchemy').text(sql))
            except Exception:
                pass
