"""Deterministic Safety Hold release guardrails (MR).

A model can never release a hold. Only `can_release(state)` authorizes release.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

_NON_CRITICAL_LEVELS = {"low", "caution", "high"}
_TERMINAL_STATES = {"confirmed_scam", "held_no_reply", "cooling_off", "handover"}


def can_release(state: Mapping[str, Any]) -> bool:
    """Return True ONLY for non-critical codeword match or valid consumed circle 'yes'.

    Timeouts, refusals, mismatches, critical codeword matches, and closed/escalated
    holds always return False.
    """
    if state.get("closed") is True:
        return False
    if state.get("outcome") in _TERMINAL_STATES or state.get("status") in _TERMINAL_STATES:
        return False

    if (
        state.get("codeword") == "match"
        and state.get("risk_level") in _NON_CRITICAL_LEVELS
    ):
        return True

    if (
        state.get("circle_reply") == "yes"
        and state.get("circle_token_valid") is True
    ):
        return True

    return False
