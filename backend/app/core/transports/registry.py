"""Shared runtime holder for active HoldManager & SMSTransport instances."""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.core.orchestration.hold_manager import HoldManager
    from app.core.transports.sms_transport import SMSTransport

_active_hold_manager: HoldManager | None = None
_active_sms_transport: SMSTransport | None = None


def set_active_hold_manager(manager: HoldManager | None) -> None:
    """Register the active HoldManager for SMS link callbacks and /family demo simulator."""
    global _active_hold_manager
    _active_hold_manager = manager


def get_active_hold_manager() -> HoldManager | None:
    """Return the active HoldManager if initialized."""
    return _active_hold_manager


def set_active_sms_transport(transport: SMSTransport | None) -> None:
    """Register the active SMSTransport instance."""
    global _active_sms_transport
    _active_sms_transport = transport


def get_active_sms_transport() -> SMSTransport | None:
    """Return the active SMSTransport if initialized."""
    return _active_sms_transport
