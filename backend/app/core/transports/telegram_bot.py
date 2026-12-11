"""Bridge module imported by `app.main._resolve_telegram_handlers()` (MR)."""

from __future__ import annotations

from typing import Any

from app.core.transports.registry import get_active_telegram_transport
from app.core.transports.telegram_transport import TelegramTransport

_fallback_transport = TelegramTransport()


async def on_start(update: Any, context: Any) -> None:
    """Delegate `/start` to the active TelegramTransport."""
    transport = get_active_telegram_transport() or _fallback_transport
    await transport.on_start(update, context)


async def on_cb(update: Any, context: Any) -> None:
    """Delegate `^cb:` callback queries to the active TelegramTransport."""
    transport = get_active_telegram_transport() or _fallback_transport
    await transport.on_cb(update, context)
