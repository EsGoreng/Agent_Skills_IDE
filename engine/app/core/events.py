"""In-process async event bus for real-time WebSocket execution streaming."""

from __future__ import annotations

import asyncio
from collections import defaultdict
from datetime import UTC, datetime
from typing import Any


class ExecutionEventBus:
    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)
        self._global_subscribers: set[asyncio.Queue[dict[str, Any]]] = set()

    def subscribe(self, execution_id: str | None = None) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=500)
        if execution_id:
            self._subscribers[execution_id].add(queue)
        else:
            self._global_subscribers.add(queue)
        return queue

    def unsubscribe(
        self, queue: asyncio.Queue[dict[str, Any]], execution_id: str | None = None
    ) -> None:
        if execution_id:
            self._subscribers[execution_id].discard(queue)
            if not self._subscribers[execution_id]:
                self._subscribers.pop(execution_id, None)
        else:
            self._global_subscribers.discard(queue)

    async def publish(
        self, event_type: str, execution_id: str, payload: dict[str, Any]
    ) -> None:
        event = {
            "type": event_type,
            "execution_id": execution_id,
            "timestamp": datetime.now(UTC).isoformat(),
            **payload,
        }
        targets = list(self._subscribers.get(execution_id, ())) + list(self._global_subscribers)
        for queue in targets:
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                queue.put_nowait(event)
            except asyncio.QueueFull:
                pass


event_bus = ExecutionEventBus()
