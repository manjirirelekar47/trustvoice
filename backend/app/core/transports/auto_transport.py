"""Auto-routing CircleTransport between SMSTransport and demo LocalTransport."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from typing import Literal

from sqlmodel import Session

from app.core.models import CoreHold
from app.core.transports.local_transport import LocalTransport
from app.core.transports.sms_transport import SMSTransport
from app.shared.config import settings
from app.shared.db import engine
from app.shared.event_bus import EventBus, event_bus
from app.shared.interfaces import Contact, SystemModeEvent

logger = logging.getLogger("trustvoice.core.transport")


class AutoTransport:
    """Routes Trusted Circle prompts per `TV_TRANSPORT` (`sms` | `local` | `auto`)."""

    def __init__(
        self,
        *,
        sms: SMSTransport | None = None,
        local: LocalTransport | None = None,
        bus: EventBus = event_bus,
        mode: Literal["sms", "local", "auto"] | None = None,
        sms_timeout_s: float = 8.0,
        session_factory: Callable[[], Session] | None = None,
    ) -> None:
        self._sms = sms
        self._local = local or LocalTransport(session_factory=session_factory)
        self._bus = bus
        self._mode = mode or settings.TV_TRANSPORT
        self._sms_timeout_s = sms_timeout_s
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

    async def _publish_mode(self, hold_id: str, fallback: str, reason: str) -> None:
        session_id = self._resolve_session_id(hold_id)
        await self._bus.publish(
            session_id,
            SystemModeEvent(fallback=fallback, reason=reason),
        )

    async def send_prompt(self, hold_id: str, contact: Contact, text_key: str) -> None:
        """Send via SMS or demo local simulator; never fake SMS delivery or release on failure."""
        if self._mode == "local":
            await self._local.send_prompt(hold_id, contact, text_key)
            await self._publish_mode(hold_id, "local_simulator", "demo_local_mode")
            return

        if self._mode == "sms":
            if self._sms is None:
                msg = "SMSTransport is required when TV_TRANSPORT=sms"
                await self._publish_mode(hold_id, "sms_delivery_failed", msg)
                raise RuntimeError(msg)
            try:
                await asyncio.wait_for(
                    self._sms.send_prompt(hold_id, contact, text_key),
                    timeout=self._sms_timeout_s,
                )
            except Exception as exc:
                logger.warning("SMS delivery failed for hold=%s contact=%s: %s", hold_id, contact.id, exc)
                await self._publish_mode(
                    hold_id,
                    "sms_delivery_failed",
                    f"SMS delivery failed for {contact.name}: {exc}",
                )
            return

        # TV_TRANSPORT == "auto"
        if self._sms is not None and self._sms.is_configured():
            try:
                await asyncio.wait_for(
                    self._sms.send_prompt(hold_id, contact, text_key),
                    timeout=self._sms_timeout_s,
                )
                return
            except Exception as exc:
                logger.warning("SMS delivery failed in auto mode for hold=%s: %s", hold_id, exc)
                await self._publish_mode(
                    hold_id,
                    "sms_delivery_failed",
                    f"SMS delivery failed for {contact.name}: {exc}",
                )
                if settings.TV_DEMO:
                    await self._publish_mode(hold_id, "local_simulator", "sms_failed_demo_fallback")
                    await self._local.send_prompt(hold_id, contact, text_key)
                return

        # SMS provider not configured
        if settings.TV_DEMO:
            await self._publish_mode(hold_id, "local_simulator", "sms_unconfigured_demo")
            await self._local.send_prompt(hold_id, contact, text_key)
        else:
            await self._publish_mode(
                hold_id,
                "sms_delivery_failed",
                "SMS provider credentials are not configured.",
            )
