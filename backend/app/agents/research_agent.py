"""
Research Agent — Workflow 3: Lead Research (Periodic).

Flow:
  1. search_web      — Tavily search for company info (deterministic, no LLM)
  2. append_note     — store timestamped raw research note
  3. refresh_profile — LLM synthesises all notes into updated company profile
"""
from __future__ import annotations
from typing import TypedDict, Annotated, Optional
import datetime
from langgraph.graph import StateGraph, END
from langgraph.graph.message import add_messages
from langchain_core.messages import HumanMessage, AIMessage, SystemMessage
from app.agents.base_agent import get_llm, COMPANY_CONTEXT


class ResearchAgentState(TypedDict):
    messages: Annotated[list, add_messages]
    # ── Inputs ──────────────────────────────────────────────────────────
    customer_id: str
    customer_name: str
    existing_profile: Optional[str]
    previous_notes: list[str]         # last N note contents for context
    knowledge_context: Optional[str]
    # ── Outputs ─────────────────────────────────────────────────────────
    raw_search_content: Optional[str]
    updated_profile: Optional[str]
    researched_at: Optional[str]
    error: Optional[str]


def search_web_node(state: ResearchAgentState) -> ResearchAgentState:
    """
    Search the internet for company information using Tavily.
    No LLM — purely deterministic API call.
    """
    try:
        from tavily import TavilyClient
        from app.core.config import settings
        if not settings.TAVILY_API_KEY:
            raise ValueError("TAVILY_API_KEY not configured")
        client = TavilyClient(api_key=settings.TAVILY_API_KEY)
        query = f"{state['customer_name']} company India wooden packaging pallets crates"
        result = client.search(query=query, max_results=5)
        raw = "\n\n".join(
            f"[{r.get('title', '')}]\n{r.get('content', '')}"
            for r in result.get("results", [])
        )
    except Exception as e:
        raw = f"Web search unavailable: {str(e)}"

    now = datetime.datetime.utcnow().isoformat()
    return {
        **state,
        "raw_search_content": raw,
        "researched_at": now,
        "messages": state["messages"] + [
            AIMessage(
                content=f"Web research completed for {state['customer_name']}.")
        ],
    }


def refresh_profile_node(state: ResearchAgentState) -> ResearchAgentState:
    """
    LLM synthesises existing profile + previous notes + latest search into
    an updated company profile summary.
    """
    llm = get_llm(temperature=0.2)

    prev_notes_text = "\n---\n".join(
        n[:600] for n in (state.get("previous_notes") or [])
    ) or "No previous research."

    response = llm.invoke([
        SystemMessage(content=f"""{COMPANY_CONTEXT}
{state.get('knowledge_context') or ''}
You are a business intelligence assistant. Write concise, factual company profiles
for our sales team. Focus on packaging-relevant information."""),
        HumanMessage(content=f"""Update the company profile for: {state['customer_name']}

Previous profile:
{state.get('existing_profile') or 'None yet.'}

Previous research notes (most recent first):
{prev_notes_text}

Latest research ({state.get('researched_at', '')}):
{(state.get('raw_search_content') or '')[:2000]}

Write an updated company profile (4-6 sentences) covering:
- What the company does and their scale/industry
- Their likely packaging needs and volumes
- Key contacts or decision makers if known
- Current supplier situation if known
- Any relevant notes for our sales team (opportunities, risks, preferences)

Be specific and actionable. Avoid generic statements."""),
    ])

    return {
        **state,
        "updated_profile": response.content,
        "messages": state["messages"] + [
            AIMessage(content="Company profile updated.")
        ],
    }


def build_research_graph() -> StateGraph:
    graph = StateGraph(ResearchAgentState)
    graph.add_node("search_web", search_web_node)
    graph.add_node("refresh_profile", refresh_profile_node)
    graph.set_entry_point("search_web")
    graph.add_edge("search_web", "refresh_profile")
    graph.add_edge("refresh_profile", END)
    return graph.compile()


research_graph = build_research_graph()


async def run_research_agent(
    customer_id: str,
    customer_name: str,
    existing_profile: str = None,
    previous_notes: list = None,
    knowledge_context: str = None,
) -> ResearchAgentState:
    initial = ResearchAgentState(
        messages=[],
        customer_id=customer_id,
        customer_name=customer_name,
        existing_profile=existing_profile,
        previous_notes=previous_notes or [],
        knowledge_context=knowledge_context,
        raw_search_content=None,
        updated_profile=None,
        researched_at=None,
        error=None,
    )
    return await research_graph.ainvoke(initial)
