"""
Agent API endpoints: trigger agents, get threads, messages, approvals.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc
from pydantic import BaseModel
from typing import Optional
from app.core.database import get_db
from app.core.auth import get_current_user
from app.core.events import broadcast
from app.models.agent import AgentThread, AgentMessage, ApprovalRequest, EmailDraft
from app.agents.orchestrator import process_sales_inquiry
from app.integrations.gmail_client import get_gmail_service, list_emails_for_agent, create_draft, apply_label_to_email

router = APIRouter(prefix="/agents", tags=["agents"])


# ── Schemas ────────────────────────────────────────────────────────────────

class SalesInquiryRequest(BaseModel):
    inquiry_text: str
    customer_name: str
    customer_email: str
    order_items: list[dict]  # [{product_id, bom_id, quantity}]
    requested_delivery_date: Optional[str] = None
    linked_email_id: Optional[str] = None


class ApprovalAction(BaseModel):
    status: str  # APPROVED, REJECTED, MODIFIED
    review_notes: Optional[str] = None
    modified_payload: Optional[dict] = None


class EmailLabelRequest(BaseModel):
    message_id: str
    agent: str  # SALES, PROCUREMENT, PRODUCTION


# ── Threads ────────────────────────────────────────────────────────────────

@router.get("/threads")
async def list_threads(
    status: Optional[str] = None,
    thread_type: Optional[str] = None,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    query = select(AgentThread).order_by(
        desc(AgentThread.created_at)).limit(limit)
    if status:
        query = query.where(AgentThread.status == status)
    if thread_type:
        query = query.where(AgentThread.thread_type == thread_type)
    result = await db.execute(query)
    threads = result.scalars().all()
    return [
        {
            "id": t.id,
            "title": t.title,
            "thread_type": t.thread_type,
            "initiating_agent": t.initiating_agent,
            "status": t.status,
            "linked_order_id": t.linked_order_id,
            "created_at": str(t.created_at),
        }
        for t in threads
    ]


@router.get("/threads/{thread_id}")
async def get_thread(
    thread_id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    thread = await db.get(AgentThread, thread_id)
    if not thread:
        raise HTTPException(404, "Thread not found")

    msgs_result = await db.execute(
        select(AgentMessage)
        .where(AgentMessage.thread_id == thread_id)
        .order_by(AgentMessage.created_at)
    )
    messages = msgs_result.scalars().all()

    approvals_result = await db.execute(
        select(ApprovalRequest).where(ApprovalRequest.thread_id == thread_id)
    )
    approvals = approvals_result.scalars().all()

    return {
        "thread": {
            "id": thread.id,
            "title": thread.title,
            "thread_type": thread.thread_type,
            "status": thread.status,
            "context": thread.context,
            "created_at": str(thread.created_at),
        },
        "messages": [
            {
                "id": m.id,
                "sender": m.sender,
                "message_type": m.message_type,
                "content": m.content,
                "metadata": m.extra_data,
                "created_at": str(m.created_at),
            }
            for m in messages
        ],
        "approvals": [
            {
                "id": a.id,
                "approval_type": a.approval_type,
                "title": a.title,
                "description": a.description,
                "status": a.status,
                "payload": a.payload,
                "created_at": str(a.created_at),
            }
            for a in approvals
        ],
    }


# ── Sales Agent ────────────────────────────────────────────────────────────

@router.post("/sales/inquiry")
async def trigger_sales_inquiry(
    request: SalesInquiryRequest,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Trigger the full Sales → Production → Procurement agent flow."""
    result = await process_sales_inquiry(
        db=db,
        inquiry_text=request.inquiry_text,
        customer_name=request.customer_name,
        customer_email=request.customer_email,
        order_items_input=request.order_items,
        requested_delivery_date=request.requested_delivery_date,
        linked_email_id=request.linked_email_id,
    )
    # New order enters the pipeline — refresh the plan
    await broadcast("plan_refresh", {
        "reason": "new_order_created",
        "order_number": result.get("order_number"),
    })
    return result


# ── Email ──────────────────────────────────────────────────────────────────

@router.get("/emails/{agent}")
async def get_agent_emails(
    agent: str,
    unread_only: bool = False,
    max_results: int = 20,
    user: dict = Depends(get_current_user),
):
    """List emails for a specific agent (SALES, PROCUREMENT, PRODUCTION)."""
    agent = agent.upper()
    if agent not in ("SALES", "PROCUREMENT", "PRODUCTION"):
        raise HTTPException(
            400, "Invalid agent. Use SALES, PROCUREMENT, or PRODUCTION")

    access_token = user.get("access_token")
    refresh_token = user.get("refresh_token")
    if not access_token:
        raise HTTPException(
            401, "Gmail access token not available. Please re-authenticate.")

    service = get_gmail_service(access_token, refresh_token)
    emails = list_emails_for_agent(
        service, agent, max_results=max_results, unread_only=unread_only)
    return {"agent": agent, "emails": emails}


@router.post("/emails/label")
async def label_email_for_agent(
    request: EmailLabelRequest,
    user: dict = Depends(get_current_user),
):
    """Manually assign an email to an agent's label."""
    access_token = user.get("access_token")
    refresh_token = user.get("refresh_token")
    service = get_gmail_service(access_token, refresh_token)
    apply_label_to_email(service, request.message_id, request.agent.upper())
    return {"success": True, "message": f"Email labeled for {request.agent} agent"}


# ── Approvals ──────────────────────────────────────────────────────────────

@router.get("/approvals")
async def list_approvals(
    status: str = "PENDING",
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    result = await db.execute(
        select(ApprovalRequest)
        .where(ApprovalRequest.status == status)
        .order_by(desc(ApprovalRequest.created_at))
    )
    approvals = result.scalars().all()
    return [
        {
            "id": a.id,
            "thread_id": a.thread_id,
            "requested_by_agent": a.requested_by_agent,
            "approval_type": a.approval_type,
            "title": a.title,
            "description": a.description,
            "payload": a.payload,
            "status": a.status,
            "created_at": str(a.created_at),
        }
        for a in approvals
    ]


@router.post("/approvals/{approval_id}/action")
async def action_approval(
    approval_id: str,
    action: ApprovalAction,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Approve, reject, or modify an approval request."""
    approval = await db.get(ApprovalRequest, approval_id)
    if not approval:
        raise HTTPException(404, "Approval not found")
    if approval.status != "PENDING":
        raise HTTPException(400, f"Approval already {approval.status}")

    approval.status = action.status
    approval.reviewed_by = user.get("email")
    approval.review_notes = action.review_notes
    if action.modified_payload:
        approval.payload = action.modified_payload

    # Update linked email draft status
    draft_result = await db.execute(
        select(EmailDraft).where(EmailDraft.approval_id == approval_id)
    )
    draft = draft_result.scalar_one_or_none()
    if draft:
        draft.status = "APPROVED" if action.status == "APPROVED" else "DISCARDED"

    await db.commit()
    return {"success": True, "approval_id": approval_id, "new_status": action.status}


# ── Email Drafts ───────────────────────────────────────────────────────────

@router.get("/drafts")
async def list_drafts(
    agent: Optional[str] = None,
    status: str = "DRAFT",
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    query = select(EmailDraft).where(EmailDraft.status ==
                                     status).order_by(desc(EmailDraft.created_at))
    if agent:
        query = query.where(EmailDraft.agent == agent.upper())
    result = await db.execute(query)
    drafts = result.scalars().all()
    return [
        {
            "id": d.id,
            "agent": d.agent,
            "to_email": d.to_email,
            "subject": d.subject,
            "body": d.body,
            "status": d.status,
            "thread_id": d.thread_id,
            "approval_id": d.approval_id,
            "created_at": str(d.created_at),
        }
        for d in drafts
    ]


@router.post("/drafts/{draft_id}/send-to-gmail")
async def push_draft_to_gmail(
    draft_id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Push an approved draft to Gmail drafts folder."""
    draft = await db.get(EmailDraft, draft_id)
    if not draft:
        raise HTTPException(404, "Draft not found")
    if draft.status not in ("APPROVED", "DRAFT"):
        raise HTTPException(400, f"Draft status is {draft.status}")

    access_token = user.get("access_token")
    refresh_token = user.get("refresh_token")
    service = get_gmail_service(access_token, refresh_token)

    result = create_draft(
        service=service,
        to=draft.to_email,
        subject=draft.subject,
        body=draft.body,
        cc=draft.cc_email,
        in_reply_to=draft.in_reply_to_email_id,
    )
    draft.gmail_draft_id = result["gmail_draft_id"]
    draft.status = "APPROVED"
    await db.commit()

    return {"success": True, "gmail_draft_id": result["gmail_draft_id"]}


# ── New Workflow Endpoints ─────────────────────────────────────────────────

class OutboundSalesRequest(BaseModel):
    customer_id: str


class InboundEnquiryRequest(BaseModel):
    enquiry_text: str
    channel: str = "EMAIL"
    sender_email: Optional[str] = None
    customer_id: Optional[str] = None


class CommLogRequest(BaseModel):
    user_message: str
    conversation_history: list = []
    customer_id: Optional[str] = None


class ReorderRequest(BaseModel):
    reorder_levels: Optional[dict] = None


@router.post("/workflows/outbound-sales")
async def trigger_outbound_sales(
    request: OutboundSalesRequest,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Workflow 1: Trigger outbound sales email for a lead."""
    from app.agents.workflow_orchestrator import run_outbound_sales_workflow
    result = await run_outbound_sales_workflow(db=db, customer_id=request.customer_id)
    if result.get("error"):
        raise HTTPException(422, result["error"])
    return result


@router.post("/workflows/inbound-sales")
async def trigger_inbound_sales(
    request: InboundEnquiryRequest,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Workflow 2: Handle inbound customer enquiry."""
    from app.agents.workflow_orchestrator import run_inbound_sales_workflow
    result = await run_inbound_sales_workflow(
        db=db,
        enquiry_text=request.enquiry_text,
        channel=request.channel,
        sender_email=request.sender_email,
        customer_id=request.customer_id,
    )
    return result


@router.post("/workflows/research/{customer_id}")
async def trigger_research(
    customer_id: str,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Workflow 3: Run lead/customer research."""
    from app.agents.workflow_orchestrator import run_research_workflow
    result = await run_research_workflow(db=db, customer_id=customer_id)
    if result.get("error"):
        raise HTTPException(422, result["error"])
    return result


@router.post("/workflows/inventory-reorder")
async def trigger_inventory_reorder(
    request: ReorderRequest,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Workflow 5: Check inventory reorder levels and create procurement plan."""
    from app.agents.workflow_orchestrator import run_inventory_reorder_workflow
    result = await run_inventory_reorder_workflow(
        db=db, reorder_levels=request.reorder_levels
    )
    return result


@router.post("/workflows/communication-log")
async def log_communication_via_chat(
    request: CommLogRequest,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Workflow 7: Log a phone/meeting conversation via Agent Hub chat."""
    from app.agents.workflow_orchestrator import run_communication_log_workflow
    result = await run_communication_log_workflow(
        db=db,
        user_message=request.user_message,
        conversation_history=request.conversation_history,
        customer_id=request.customer_id,
    )
    return result
