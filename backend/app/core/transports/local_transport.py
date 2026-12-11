"""Local offline Trusted Circle simulator transport sharing single-use tokens (MR)."""

from __future__ import annotations

from collections.abc import Callable

from sqlmodel import Session

from app.core.security import create_callback_token
from app.core.transports.telegram_transport import PROMPT_TEXT
from app.shared.config import settings
from app.shared.db import engine
from app.shared.interfaces import Contact


class LocalTransport:
    """Offline CircleTransport backing `/api/core/family/*` with `core_callbacks` tokens."""

    def __init__(
        self,
        *,
        session_factory: Callable[[], Session] | None = None,
        ttl_seconds: int | None = None,
    ) -> None:
        self._session_factory = session_factory or (lambda: Session(engine))
        self._ttl_seconds = settings.circle_timeout_s if ttl_seconds is None else ttl_seconds
        self.prompt_text = PROMPT_TEXT

    async def send_prompt(self, hold_id: str, contact: Contact, text_key: str) -> None:
        """Create single-use `yes`/`no` tokens in `core_callbacks` for `/family` UI."""
        _ = text_key
        with self._session_factory() as db:
            create_callback_token(
                db,
                hold_id=hold_id,
                contact_id=contact.id,
                action="yes",
                ttl_seconds=self._ttl_seconds,
            )
            create_callback_token(
                db,
                hold_id=hold_id,
                contact_id=contact.id,
                action="no",
                ttl_seconds=self._ttl_seconds,
            )
