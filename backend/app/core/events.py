"""
Shared broadcast helper.

Routers import `broadcast` from here instead of importing `manager`
from main.py directly (which would create circular imports).
"""
from __future__ import annotations
import json
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from fastapi import WebSocket


class _ConnectionManager:
    def __init__(self):
        self.active: list["WebSocket"] = []

    async def connect(self, ws: "WebSocket"):
        await ws.accept()
        self.active.append(ws)

    def disconnect(self, ws: "WebSocket"):
        if ws in self.active:
            self.active.remove(ws)

    async def broadcast(self, message: dict):
        dead = []
        for ws in self.active:
            try:
                await ws.send_text(json.dumps(message))
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(ws)


# Singleton — imported by main.py and all routers
manager = _ConnectionManager()


async def broadcast(event_type: str, payload: dict | None = None):
    """Convenience wrapper used by routers."""
    await manager.broadcast({"type": event_type, **(payload or {})})
