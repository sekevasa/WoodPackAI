"""
Agent conversation threads, messages, approvals, email drafts, knowledge entries
"""
from sqlalchemy import String, ForeignKey, Text, JSON, Boolean
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.models.base_model import TimestampMixin, gen_uuid


class AgentThread(Base, TimestampMixin):
    __tablename__ = "agent_threads"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    thread_type: Mapped[str] = mapped_column(String(50), nullable=False)
    # SALES_INQUIRY, PRODUCTION_PLANNING, PROCUREMENT, INTER_AGENT
    initiating_agent: Mapped[str] = mapped_column(String(50), nullable=False)
    # SALES, PRODUCTION, PROCUREMENT, HUMAN
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="ACTIVE")
    # ACTIVE, PENDING_APPROVAL, RESOLVED, ESCALATED
    linked_order_id: Mapped[str] = mapped_column(String, nullable=True)
    linked_email_id: Mapped[str] = mapped_column(String(255), nullable=True)
    context: Mapped[dict] = mapped_column(JSON, nullable=True)

    messages: Mapped[list["AgentMessage"]] = relationship(
        back_populates="thread")
    approvals: Mapped[list["ApprovalRequest"]
                      ] = relationship(back_populates="thread")


class AgentMessage(Base, TimestampMixin):
    __tablename__ = "agent_messages"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    thread_id: Mapped[str] = mapped_column(
        ForeignKey("agent_threads.id"), nullable=False)
    sender: Mapped[str] = mapped_column(String(50), nullable=False)
    # SALES, PRODUCTION, PROCUREMENT, HUMAN, SYSTEM
    message_type: Mapped[str] = mapped_column(
        String(30), nullable=False, default="TEXT")
    # TEXT, ACTION, QUERY, RESPONSE, DECISION
    content: Mapped[str] = mapped_column(Text, nullable=False)
    extra_data: Mapped[dict] = mapped_column(JSON, nullable=True)

    thread: Mapped["AgentThread"] = relationship(back_populates="messages")


class ApprovalRequest(Base, TimestampMixin):
    __tablename__ = "approval_requests"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    thread_id: Mapped[str] = mapped_column(
        ForeignKey("agent_threads.id"), nullable=False)
    requested_by_agent: Mapped[str] = mapped_column(String(50), nullable=False)
    approval_type: Mapped[str] = mapped_column(String(50), nullable=False)
    # QUOTE_SEND, PO_SEND, EMAIL_SEND, SALES_COMMIT, PROCUREMENT_DECISION
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=True)
    payload: Mapped[dict] = mapped_column(
        JSON, nullable=True)  # full context for human review
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="PENDING")
    # PENDING, APPROVED, REJECTED, MODIFIED
    reviewed_by: Mapped[str] = mapped_column(String(255), nullable=True)
    review_notes: Mapped[str] = mapped_column(Text, nullable=True)

    thread: Mapped["AgentThread"] = relationship(back_populates="approvals")


class EmailDraft(Base, TimestampMixin):
    __tablename__ = "email_drafts"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    # SALES, PROCUREMENT, PRODUCTION
    agent: Mapped[str] = mapped_column(String(50), nullable=False)
    gmail_draft_id: Mapped[str] = mapped_column(
        String(255), nullable=True)  # Gmail API draft ID
    thread_id: Mapped[str] = mapped_column(
        ForeignKey("agent_threads.id"), nullable=True)
    approval_id: Mapped[str] = mapped_column(
        ForeignKey("approval_requests.id"), nullable=True)
    to_email: Mapped[str] = mapped_column(String(255), nullable=False)
    cc_email: Mapped[str] = mapped_column(String(500), nullable=True)
    subject: Mapped[str] = mapped_column(String(500), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    in_reply_to_email_id: Mapped[str] = mapped_column(
        String(255), nullable=True)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="DRAFT")
    # DRAFT, APPROVED, SENT, DISCARDED
    sent_at: Mapped[str] = mapped_column(String, nullable=True)


class AgentKnowledge(Base, TimestampMixin):
    """
    Structured knowledge entries injected into agent system prompts.
    category='param'  → used directly in code (e.g. qc_buffer_days)
    category='note'   → appended as free-text to LLM system prompt
    """
    __tablename__ = "agent_knowledge"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=gen_uuid)
    agent: Mapped[str] = mapped_column(String(50), nullable=False)
    # SALES, PROCUREMENT, PRODUCTION, ALL
    category: Mapped[str] = mapped_column(String(30), nullable=False)
    # param | note
    key: Mapped[str] = mapped_column(String(255), nullable=False)
    value: Mapped[str] = mapped_column(Text, nullable=False)
    is_active: Mapped[bool] = mapped_column(
        Boolean, default=True, nullable=False)
    created_by: Mapped[str] = mapped_column(String(255), nullable=True)
    # human | agent_chat
    source: Mapped[str] = mapped_column(
        String(30), nullable=True, default="human")
