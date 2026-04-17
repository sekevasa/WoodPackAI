"""
Agent Knowledge API — CRUD for knowledge entries + agent chat endpoint.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, desc
from pydantic import BaseModel
from typing import Optional
from app.core.database import get_db
from app.core.auth import get_current_user
from app.models.agent import AgentKnowledge, AgentThread, AgentMessage, ApprovalRequest
from app.models.base_model import gen_uuid

router = APIRouter(prefix="/agents/knowledge", tags=["knowledge"])


# ── Schemas ────────────────────────────────────────────────────────────────

class KnowledgeIn(BaseModel):
    agent: str          # SALES | PROCUREMENT | PRODUCTION | ALL
    category: str       # param | note
    key: str
    value: str


class ChatMessageIn(BaseModel):
    agent: str
    message: str


# ── Knowledge CRUD ─────────────────────────────────────────────────────────

@router.get("")
async def list_knowledge(
    agent: Optional[str] = None,
    category: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    q = select(AgentKnowledge).order_by(
        AgentKnowledge.agent, AgentKnowledge.category, AgentKnowledge.key
    )
    if agent:
        q = q.where(AgentKnowledge.agent == agent.upper())
    if category:
        q = q.where(AgentKnowledge.category == category)
    result = await db.execute(q)
    rows = result.scalars().all()
    return [
        {
            "id": r.id, "agent": r.agent, "category": r.category,
            "key": r.key, "value": r.value, "is_active": r.is_active,
            "source": r.source, "created_at": str(r.created_at),
        }
        for r in rows
    ]


@router.post("")
async def create_knowledge(
    data: KnowledgeIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    entry = AgentKnowledge(
        id=gen_uuid(),
        agent=data.agent.upper(),
        category=data.category,
        key=data.key,
        value=data.value,
        is_active=True,
        created_by=user.get("email"),
        source="human",
    )
    db.add(entry)
    await db.commit()
    await db.refresh(entry)
    return {"id": entry.id, "key": entry.key}


@router.put("/{id}")
async def update_knowledge(
    id: str,
    data: KnowledgeIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    entry = await db.get(AgentKnowledge, id)
    if not entry:
        raise HTTPException(404, "Entry not found")
    entry.agent = data.agent.upper()
    entry.category = data.category
    entry.key = data.key
    entry.value = data.value
    await db.commit()
    return {"success": True}


@router.patch("/{id}/toggle")
async def toggle_knowledge(
    id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    entry = await db.get(AgentKnowledge, id)
    if not entry:
        raise HTTPException(404, "Entry not found")
    entry.is_active = not entry.is_active
    await db.commit()
    return {"id": id, "is_active": entry.is_active}


@router.delete("/{id}")
async def delete_knowledge(
    id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    entry = await db.get(AgentKnowledge, id)
    if not entry:
        raise HTTPException(404, "Entry not found")
    await db.delete(entry)
    await db.commit()
    return {"success": True}


# ── Agent stats (for Hub dashboard) ───────────────────────────────────────

@router.get("/stats")
async def agent_stats(
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Per-agent thread counts, pending approvals, last activity."""
    agents = ["SALES", "PRODUCTION", "PROCUREMENT"]
    stats = {}
    for ag in agents:
        total = await db.scalar(
            select(func.count()).select_from(AgentThread)
            .where(AgentThread.initiating_agent == ag)
        )
        pending = await db.scalar(
            select(func.count()).select_from(ApprovalRequest)
            .where(ApprovalRequest.requested_by_agent == ag,
                   ApprovalRequest.status == "PENDING")
        )
        last_thread = await db.execute(
            select(AgentThread.created_at)
            .where(AgentThread.initiating_agent == ag)
            .order_by(desc(AgentThread.created_at)).limit(1)
        )
        last = last_thread.scalar_one_or_none()
        knowledge_count = await db.scalar(
            select(func.count()).select_from(AgentKnowledge)
            .where(
                AgentKnowledge.is_active == True,
                AgentKnowledge.agent.in_([ag, "ALL"])
            )
        )
        stats[ag] = {
            "total_threads": total or 0,
            "pending_approvals": pending or 0,
            "last_activity": str(last) if last else None,
            "knowledge_entries": knowledge_count or 0,
        }
    return stats


# ── Agent chat (conversational training) ──────────────────────────────────

@router.post("/chat")
async def chat_with_agent(
    data: ChatMessageIn,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Send a message to an agent. The agent responds using its knowledge context.
    If the message contains a directive (e.g. 'remember that...', 'always...'),
    the agent will also create a knowledge entry.
    Messages are stored in a persistent TRAINING thread per agent.
    """
    from app.agents.base_agent import get_llm, COMPANY_CONTEXT
    from langchain_core.messages import HumanMessage, SystemMessage

    agent = data.agent.upper()

    # Load active knowledge for this agent
    knowledge_result = await db.execute(
        select(AgentKnowledge).where(
            AgentKnowledge.is_active == True,
            AgentKnowledge.agent.in_([agent, "ALL"])
        ).order_by(AgentKnowledge.category, AgentKnowledge.key)
    )
    knowledge_entries = knowledge_result.scalars().all()

    knowledge_context = ""
    if knowledge_entries:
        notes = [e for e in knowledge_entries if e.category == "note"]
        params = [e for e in knowledge_entries if e.category == "param"]
        if params:
            knowledge_context += "\n\nCurrent parameters:\n" + "\n".join(
                f"  {e.key} = {e.value}" for e in params
            )
        if notes:
            knowledge_context += "\n\nKnowledge notes:\n" + "\n".join(
                f"  [{e.key}] {e.value}" for e in notes
            )

    # Find or create a training thread for this agent
    thread_result = await db.execute(
        select(AgentThread).where(
            AgentThread.thread_type == "TRAINING",
            AgentThread.initiating_agent == agent,
            AgentThread.status == "ACTIVE",
        ).order_by(desc(AgentThread.created_at)).limit(1)
    )
    thread = thread_result.scalar_one_or_none()
    if not thread:
        thread = AgentThread(
            id=gen_uuid(),
            title=f"{agent} Agent — Training Session",
            thread_type="TRAINING",
            initiating_agent=agent,
            status="ACTIVE",
            context={"type": "training"},
        )
        db.add(thread)
        await db.flush()

    # Load recent conversation history (last 10 messages)
    history_result = await db.execute(
        select(AgentMessage)
        .where(AgentMessage.thread_id == thread.id)
        .order_by(desc(AgentMessage.created_at)).limit(10)
    )
    history = list(reversed(history_result.scalars().all()))

    # Build LLM messages
    agent_role_map = {
        "SALES": "Sales Agent — handles customer inquiries, quotes, and email drafts",
        "PRODUCTION": "Production Planning Agent — handles scheduling, cutting stock, and capacity",
        "PROCUREMENT": "Procurement Agent — handles supplier selection, POs, and material sourcing",
    }
    role_desc = agent_role_map.get(agent, f"{agent} Agent")

    system_prompt = f"""{COMPANY_CONTEXT}

You are the {role_desc}.{knowledge_context}

You are in a training/configuration session with a human operator.
They may:
- Ask you questions about your current knowledge or behavior
- Give you new instructions or rules to follow
- Ask you to explain how you handle certain situations
- Redirect your workflows or priorities

When the operator gives you a new rule or instruction to remember, acknowledge it clearly
and indicate it will be applied to future operations.
Be concise and direct."""

    llm_messages = [SystemMessage(content=system_prompt)]
    for msg in history:
        if msg.sender == "HUMAN":
            llm_messages.append(HumanMessage(content=msg.content))
        else:
            from langchain_core.messages import AIMessage
            llm_messages.append(AIMessage(content=msg.content))
    llm_messages.append(HumanMessage(content=data.message))

    # Decide: does this need LLM? Only skip LLM for trivial status queries
    # that can be answered from DB stats — everything else goes to LLM
    needs_llm = True
    simple_response = None
    lower_msg = data.message.lower().strip()
    if lower_msg in ("status", "ping", "hello", "hi"):
        needs_llm = False
        simple_response = f"I'm the {role_desc}. Ready to assist. What would you like to configure or discuss?"

    # Store human message
    db.add(AgentMessage(
        id=gen_uuid(), thread_id=thread.id,
        sender="HUMAN", message_type="TEXT", content=data.message,
    ))

    if needs_llm:
        llm = get_llm(temperature=0.3)
        response = llm.invoke(llm_messages)
        reply = response.content

        # Auto-create knowledge entry if message is a directive
        directive_keywords = ["remember", "always", "never", "from now on",
                              "make sure", "ensure", "prefer", "avoid", "use"]
        is_directive = any(kw in lower_msg for kw in directive_keywords)
        if is_directive:
            db.add(AgentKnowledge(
                id=gen_uuid(), agent=agent, category="note",
                key=f"chat_instruction_{gen_uuid()[:8]}",
                value=data.message,
                is_active=True,
                created_by=user.get("email"),
                source="agent_chat",
            ))
    else:
        reply = simple_response

    # Store agent reply
    db.add(AgentMessage(
        id=gen_uuid(), thread_id=thread.id,
        sender=agent, message_type="RESPONSE", content=reply,
    ))

    await db.commit()
    return {
        "reply": reply,
        "thread_id": thread.id,
        "knowledge_saved": needs_llm and any(
            kw in lower_msg for kw in ["remember", "always", "never", "from now on",
                                       "make sure", "ensure", "prefer", "avoid", "use"]
        ),
    }
