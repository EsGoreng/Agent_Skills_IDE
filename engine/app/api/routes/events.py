"""Authenticated WebSocket endpoint for real-time execution streaming."""

from __future__ import annotations

import asyncio
import hmac

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect, status

from app.core.config import get_settings
from app.core.events import event_bus

router = APIRouter(tags=["events"])


@router.websocket("/events")
async def stream_events(
    websocket: WebSocket,
    token: str | None = Query(default=None),
    execution_id: str | None = Query(default=None),
) -> None:
    settings = get_settings()
    if not token or not hmac.compare_digest(token, settings.session_token):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    origin = websocket.headers.get("origin")
    if origin and origin not in settings.allowed_origins:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    await websocket.accept()
    queue = event_bus.subscribe(execution_id)
    try:
        while True:
            try:
                event = await asyncio.wait_for(queue.get(), timeout=15.0)
                await websocket.send_json(event)
            except TimeoutError:
                await websocket.send_json({"type": "heartbeat"})
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        event_bus.unsubscribe(queue, execution_id)
