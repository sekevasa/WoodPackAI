"""
Gmail integration using Google API.
Handles reading emails per agent label, creating drafts, managing labels.
"""
import base64
import email as email_lib
from typing import Optional
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError
from app.core.config import settings


SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.compose",
    "https://www.googleapis.com/auth/gmail.labels",
    "https://www.googleapis.com/auth/gmail.modify",
]

AGENT_LABEL_MAP = {
    "SALES": settings.GMAIL_LABEL_SALES,
    "PROCUREMENT": settings.GMAIL_LABEL_PROCUREMENT,
    "PRODUCTION": settings.GMAIL_LABEL_PRODUCTION,
}


def get_gmail_service(access_token: str, refresh_token: str):
    creds = Credentials(
        token=access_token,
        refresh_token=refresh_token,
        token_uri="https://oauth2.googleapis.com/token",
        client_id=settings.GOOGLE_CLIENT_ID,
        client_secret=settings.GOOGLE_CLIENT_SECRET,
        scopes=SCOPES,
    )
    return build("gmail", "v1", credentials=creds)


def ensure_label_exists(service, label_name: str) -> str:
    """Create label if it doesn't exist, return label id."""
    try:
        results = service.users().labels().list(userId="me").execute()
        labels = results.get("labels", [])
        for label in labels:
            if label["name"] == label_name:
                return label["id"]
        # Create it
        created = service.users().labels().create(
            userId="me",
            body={"name": label_name, "labelListVisibility": "labelShow",
                  "messageListVisibility": "show"},
        ).execute()
        return created["id"]
    except HttpError as e:
        raise RuntimeError(f"Gmail label error: {e}")


def list_emails_for_agent(service, agent: str, max_results: int = 20, unread_only: bool = False) -> list[dict]:
    """List emails tagged with the agent's label."""
    label_name = AGENT_LABEL_MAP.get(agent)
    if not label_name:
        raise ValueError(f"Unknown agent: {agent}")

    label_id = ensure_label_exists(service, label_name)
    query = f"label:{label_id}"
    if unread_only:
        query += " is:unread"

    try:
        result = service.users().messages().list(
            userId="me", q=query, maxResults=max_results
        ).execute()
        messages = result.get("messages", [])
        return [get_email_detail(service, m["id"]) for m in messages]
    except HttpError as e:
        raise RuntimeError(f"Gmail list error: {e}")


def get_email_detail(service, message_id: str) -> dict:
    """Fetch full email detail."""
    msg = service.users().messages().get(
        userId="me", id=message_id, format="full").execute()
    headers = {h["name"]: h["value"]
               for h in msg["payload"].get("headers", [])}
    body = _extract_body(msg["payload"])
    return {
        "id": msg["id"],
        "thread_id": msg["threadId"],
        "subject": headers.get("Subject", ""),
        "from": headers.get("From", ""),
        "to": headers.get("To", ""),
        "date": headers.get("Date", ""),
        "snippet": msg.get("snippet", ""),
        "body": body,
        "label_ids": msg.get("labelIds", []),
    }


def _extract_body(payload: dict) -> str:
    """Recursively extract plain text body."""
    if payload.get("mimeType") == "text/plain":
        data = payload.get("body", {}).get("data", "")
        return base64.urlsafe_b64decode(data + "==").decode("utf-8", errors="ignore")
    for part in payload.get("parts", []):
        result = _extract_body(part)
        if result:
            return result
    return ""


def create_draft(
    service,
    to: str,
    subject: str,
    body: str,
    cc: Optional[str] = None,
    in_reply_to: Optional[str] = None,
    thread_id: Optional[str] = None,
) -> dict:
    """Create a Gmail draft and return draft metadata."""
    message_lines = [
        f"To: {to}",
        f"Subject: {subject}",
    ]
    if cc:
        message_lines.append(f"Cc: {cc}")
    if in_reply_to:
        message_lines.append(f"In-Reply-To: {in_reply_to}")
    message_lines.append("Content-Type: text/plain; charset=utf-8")
    message_lines.append("")
    message_lines.append(body)

    raw = base64.urlsafe_b64encode(
        "\n".join(message_lines).encode("utf-8")).decode("utf-8")
    draft_body = {"message": {"raw": raw}}
    if thread_id:
        draft_body["message"]["threadId"] = thread_id

    draft = service.users().drafts().create(userId="me", body=draft_body).execute()
    return {"gmail_draft_id": draft["id"], "message_id": draft["message"]["id"]}


def apply_label_to_email(service, message_id: str, agent: str):
    """Tag an email with the agent's label for routing."""
    label_name = AGENT_LABEL_MAP.get(agent)
    if not label_name:
        raise ValueError(f"Unknown agent: {agent}")
    label_id = ensure_label_exists(service, label_name)
    service.users().messages().modify(
        userId="me",
        id=message_id,
        body={"addLabelIds": [label_id]},
    ).execute()
