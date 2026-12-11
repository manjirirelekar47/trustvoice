"""Shared runtime holder for active HoldManager & TelegramTransport instances (MR)."""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.core.orchestration.hold_manager import HoldManager
    from app.core.transports.telegram_transport import TelegramTransport

_active_hold_manager: HoldManager | None = None
_active_telegram_transport: TelegramTransport | None = None


def set_active_hold_manager(manager: HoldManager | None) -> None:
    """Register the active HoldManager for transport callbacks and /family router."""
    global _active_hold_manager
    _active_hold_manager = manager


def get_active_hold_manager() -> HoldManager | None:
    """Return the active HoldManager if initialized."""
    return _active_hold_manager


def set_active_telegram_transport(transport: TelegramTransport | None) -> None:
    """Register the active TelegramTransport for main.py lifespan handler bridging."""
    global _active_telegram_transport
    _active_telegram_transport = transport


def get_active_telegram_transport() -> TelegramTransport | None:
    """Return the active TelegramTransport if initialized."""
    return _active_telegram_transport
