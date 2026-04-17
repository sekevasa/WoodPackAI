"""
One-time migration: copy existing Customer.address to EntityLocation (both COMMUNICATION and DELIVERY).
Run once after deploying the CRM schema changes.
"""
from app.models.base_model import gen_uuid
from app.models.crm import EntityLocation, Contact
from app.models.master import Customer
from app.core.config import settings
import asyncio
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy import select, text
import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))


async def migrate():
    engine = create_async_engine(settings.DATABASE_URL, echo=False)
    Session = async_sessionmaker(engine, expire_on_commit=False)

    async with Session() as db:
        result = await db.execute(select(Customer))
        customers = result.scalars().all()
        migrated = 0

        for c in customers:
            # Check if already migrated
            existing = await db.execute(
                select(EntityLocation).where(
                    EntityLocation.entity_id == c.id,
                    EntityLocation.entity_type == "CUSTOMER",
                ).limit(1)
            )
            if existing.scalar_one_or_none():
                continue  # already done

            addr = c.address or ""

            # Create communication address
            db.add(EntityLocation(
                id=gen_uuid(), entity_type="CUSTOMER", entity_id=c.id,
                location_type="COMMUNICATION", label="Primary",
                address_line1=addr[:255] if addr else None,
                is_primary=True, is_active=True,
            ))
            # Create delivery address (same)
            db.add(EntityLocation(
                id=gen_uuid(), entity_type="CUSTOMER", entity_id=c.id,
                location_type="DELIVERY", label="Primary",
                address_line1=addr[:255] if addr else None,
                is_primary=True, is_active=True,
            ))

            # Migrate contact_person to Contact
            if c.contact_person:
                parts = c.contact_person.strip().split(" ", 1)
                db.add(Contact(
                    id=gen_uuid(), entity_type="CUSTOMER", entity_id=c.id,
                    first_name=parts[0],
                    last_name=parts[1] if len(parts) > 1 else None,
                    email=c.email, phone=c.phone,
                    is_primary=True, is_active=True,
                ))

            migrated += 1

        await db.commit()
        print(f"Migrated {migrated} customers.")

    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(migrate())
