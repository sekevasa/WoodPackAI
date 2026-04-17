"""
Base agent class with shared utilities for all WoodPack agents.
"""
from langchain_openai import ChatOpenAI
from langchain_core.messages import HumanMessage, AIMessage, SystemMessage
from app.core.config import settings


def get_llm(temperature: float = 0.2) -> ChatOpenAI:
    return ChatOpenAI(
        model=settings.LLM_MODEL,
        api_key=settings.OPENAI_API_KEY,
        temperature=temperature,
    )


COMPANY_CONTEXT = """
You are an AI agent for a wooden packaging solutions company in India.
The company manufactures pallets, crates, and custom wooden packaging.
Raw materials include logs and cut timber (measured in CFT) and plywood (measured in SQFT).
Operations include: Cutting, Seasoning, Planing, Heat Stamping, Nailing, Assembly, QC.
All pricing is in Indian Rupees (INR). GST compliance is required.
Work shift: 9 AM to 6 PM, Monday to Saturday.
Always be precise, data-driven, and flag uncertainties clearly.
Never commit to a customer without checking production capacity and inventory.
"""


async def build_system_prompt(agent: str, db) -> str:
    """
    Build the system prompt for an agent by injecting active knowledge entries.
    Params are listed as structured key=value; notes are appended as free-text.
    Only calls DB — no LLM needed here.
    """
    from sqlalchemy import select
    from app.models.agent import AgentKnowledge

    result = await db.execute(
        select(AgentKnowledge).where(
            AgentKnowledge.is_active == True,
            AgentKnowledge.agent.in_([agent.upper(), "ALL"])
        ).order_by(AgentKnowledge.category, AgentKnowledge.key)
    )
    entries = result.scalars().all()

    if not entries:
        return COMPANY_CONTEXT

    params = [e for e in entries if e.category == "param"]
    notes = [e for e in entries if e.category == "note"]

    extra = ""
    if params:
        extra += "\n\nConfigured parameters (use these values in your decisions):\n"
        extra += "\n".join(f"  {e.key} = {e.value}" for e in params)
    if notes:
        extra += "\n\nOperational knowledge (apply these rules):\n"
        extra += "\n".join(f"  - {e.value}" for e in notes)

    return COMPANY_CONTEXT + extra
