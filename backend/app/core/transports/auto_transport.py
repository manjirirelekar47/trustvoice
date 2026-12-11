"""Auto-failover CircleTransport switching between Telegram and LocalTransport (MR)."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from typing import Literal

from sqlmodel import Session

from app.core.models import CoreHold
from app.core.transports.local_transport import LocalTransport
from app.core.transports.telegram_transport import TelegramTransport
from app.shared.config import settings
from app.shared.db import engine
from app.shared.event_bus import EventBus, event_bus
from app.shared.interfaces import Contact, SystemModeEvent


class AutoTransport:
    """Routes Trusted Circle prompts per `TV_TRANSPORT` with 3s Telegram failover."""

    def __init__(
        self,
        *,
        telegram: TelegramTransport | None = None,
        local: LocalTransport | None = None,
        bus: EventBus = event_bus,
        mode: Literal["telegram", "local", "auto"] | None = None,
        telegram_timeout_s: float = 3.0,
        session_factory: Callable[[], Session] | None = None,
    ) -> None:
        self._telegram = telegram
        self._local = local or LocalTransport(session_factory=session_factory)
        self._bus = bus
        self._mode = mode or settings.TV_TRANSPORT
        self._telegram_timeout_s = telegram_timeout_s
        self._session_factory = session_factory or (lambda: Session(engine))

    def _resolve_session_id(self, hold_id: str) -> str:
        try:
            with self._session_factory() as db:
                hold = db.get(CoreHold, hold_id)
                if hold is not None and hold.session_id:
                    return hold.session_id
        except Exception:
            pass
        return hold_id

    async def send_prompt(self, hold_id: str, contact: Contact, text_key: str) -> None:
        """Send via configured transport; fail over to LocalTransport within 3s in auto mode."""
        if self._mode == "local":
            await self._local.send_prompt(hold_id, contact, text_key)
            return

        if self._mode == "telegram":
            if self._telegram is None:
                raise RuntimeError("TelegramTransport is required when TV_TRANSPORT=telegram")
            await asyncio.wait_for(
                self._telegram.send_prompt(hold_id, contact, text_key),
                timeout=self._telegram_timeout_s,
            )
            return

        # TV_TRANSPORT == "auto": try Telegram with 3s ceiling, else fail over to local
        try:
            if self._telegram is None:
                raise RuntimeError("TelegramTransport unavailable")
            await asyncio.wait_for(
                self._telegram.send_prompt(hold_id, contact, text_key),
                timeout=self._telegram_timeout_s,
            )
        except Exception:
            session_id = self._resolve_session_id(hold_id)
            await self._bus.publish(
                session_id,
                SystemModeEvent(
                    fallback="local_simulator",
                    reason="telegram_offline",
                ),
            )
            await self._local.send_prompt(hold_id, contact, text_key)
