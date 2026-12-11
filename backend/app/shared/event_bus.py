"""Asyncio pub/sub EventBus connecting risk engine, hold graph, and WS gateway (FROZEN)."""

from __future__ import annotations

import asyncio
from collections import defaultdict
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from pydantic import BaseModel


class EventBus:
    """In-process asyncio pub/sub keyed by `session_id`."""

    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)

    @staticmethod
    def _serialize(event: BaseModel | dict[str, Any]) -> dict[str, Any]:
        if isinstance(event, BaseModel):
            return event.model_dump()
        return dict(event)

    def subscribe(self, session_id: str) -> asyncio.Queue[dict[str, Any]]:
        """Register a subscriber queue for a session."""
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self._subscribers[session_id].add(queue)
        return queue

    def unsubscribe(self, session_id: str, queue: asyncio.Queue[dict[str, Any]]) -> None:
        """Remove a subscriber queue for a session."""
        queues = self._subscribers.get(session_id)
        if not queues:
            return
        queues.discard(queue)
        if not queues:
            self._subscribers.pop(session_id, None)

    async def publish(self, session_id: str, event: BaseModel | dict[str, Any]) -> None:
        """Broadcast an event payload to all active subscribers for `session_id`."""
        payload = self._serialize(event)
        for queue in list(self._subscribers.get(session_id, ())):
            await queue.put(payload)

    @asynccontextmanager
    async def subscription(self, session_id: str) -> AsyncIterator[asyncio.Queue[dict[str, Any]]]:
        """Context manager that subscribes on entry and cleans up on exit."""
        queue = self.subscribe(session_id)
        try:
            yield queue
        finally:
            self.unsubscribe(session_id, queue)


event_bus = EventBus()
