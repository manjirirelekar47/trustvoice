"""LangGraph Safety Hold state machine (MR, Section 9.3).

Nodes never publish WebSocket events directly; only `notify` performs side effects
(idempotent on `(hold_id, contact_idx)`). Separate `interrupt()` nodes guard
`codeword`, `await`, and `cooling_off`.
"""

from __future__ import annotations

import inspect
from collections.abc import Callable
from typing import Any, Literal, TypedDict

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import interrupt

from app.core.orchestration.guardrails import can_release
from app.core.security import verify_family_codeword
from app.shared.config import settings
from app.shared.db import engine
from app.shared.interfaces import CircleTransport, CodewordResult, Contact
from sqlmodel import Session


class HoldState(TypedDict, total=False):
    """State persisted across interrupts in `InMemorySaver`."""

    hold_id: str
    session_id: str
    risk_level: str
    contacts: list[dict[str, Any]]
    codeword: Literal["pending", "match", "mismatch", "refused"]
    contact_idx: int
    circle_reply: Literal["yes", "no", "timeout"]
    circle_token_valid: bool
    outcome: Literal["released", "confirmed_scam", "held_no_reply"]


def _default_verify_codeword(attempt: Any) -> CodewordResult:
    """Verify an interrupt resume payload against the stored scrypt family codeword."""
    if isinstance(attempt, dict):
        answer_text = attempt.get("answer_text")
        refused = bool(attempt.get("refused", False))
    else:
        answer_text = attempt if isinstance(attempt, str) else None
        refused = attempt is None
    with Session(engine) as session:
        return verify_family_codeword(session, answer_text, refused=refused)


def build_hold_graph(
    transport: CircleTransport,
    *,
    verify_codeword_fn: Callable[[Any], CodewordResult] | None = None,
    cooling_seconds: int | None = None,
):
    """Compile a Safety Hold `StateGraph(HoldState)` with `InMemorySaver`."""
    verifier = verify_codeword_fn or _default_verify_codeword
    cooling_s = settings.cooling_off_s if cooling_seconds is None else cooling_seconds
    notified_pairs: set[tuple[str, int]] = set()

    def n_codeword(s: HoldState) -> dict[str, Any]:
        """HITL: pause and verify the caller's spoken/typed code word."""
        attempt = interrupt({"type": "hold.codeword_request", "hold_id": s["hold_id"]})
        result = verifier(attempt)
        return {"codeword": result, "circle_token_valid": False}

    async def n_notify(s: HoldState) -> dict[str, Any]:
        """ONLY node with side effects; idempotent on `(hold_id, contact_idx)`."""
        hold_id = s["hold_id"]
        idx = int(s.get("contact_idx", 0))
        contacts = s.get("contacts") or []
        key = (hold_id, idx)
        if 0 <= idx < len(contacts) and key not in notified_pairs:
            notified_pairs.add(key)
            raw_contact = contacts[idx]
            contact = (
                raw_contact
                if isinstance(raw_contact, Contact)
                else Contact.model_validate(raw_contact)
            )
            send_result = transport.send_prompt(hold_id, contact, "circle.prompt")
            if inspect.isawaitable(send_result):
                await send_result
        return {}

    def n_await(s: HoldState) -> dict[str, Any]:
        """Separate interrupt node because LangGraph re-runs interrupted nodes from top."""
        idx = int(s.get("contact_idx", 0))
        contacts = s.get("contacts") or []
        if idx >= len(contacts):
            return {"circle_reply": "timeout", "circle_token_valid": False}

        resumed = interrupt({"type": "hold.await_circle", "idx": idx})
        if isinstance(resumed, dict):
            reply = str(resumed.get("reply", "timeout"))
            token_valid = bool(resumed.get("token_valid", False)) and reply == "yes"
        else:
            reply = str(resumed)
            token_valid = False

        if reply not in {"yes", "no", "timeout"}:
            reply = "timeout"
            token_valid = False
        return {"circle_reply": reply, "circle_token_valid": token_valid}

    def n_next(s: HoldState) -> dict[str, Any]:
        """Advance to the next Trusted Circle contact."""
        return {"contact_idx": int(s.get("contact_idx", 0)) + 1, "circle_token_valid": False}

    def n_released(_s: HoldState) -> dict[str, Any]:
        """Terminal verified-release node (never enters cooling_off)."""
        return {"outcome": "released"}

    def n_confirmed_scam(_s: HoldState) -> dict[str, Any]:
        """Mark hold as confirmed scam before cooling-off."""
        return {"outcome": "confirmed_scam"}

    def n_held_no_reply(_s: HoldState) -> dict[str, Any]:
        """Mark hold as unconfirmed after all Trusted Circle contacts timed out."""
        return {"outcome": "held_no_reply"}

    def n_cooling(_s: HoldState) -> dict[str, Any]:
        """Pause for the cooling-off timer; gateway timer resumes it."""
        interrupt({"type": "hold.cooling_off", "seconds": cooling_s})
        return {}

    def n_handover(_s: HoldState) -> dict[str, Any]:
        """Final handover step showing Call 1930 and golden-hour checklist."""
        return {}

    def route_code(s: HoldState) -> str:
        return "released" if can_release(s) else "notify"

    def route_reply(s: HoldState) -> str:
        if s.get("circle_reply") == "yes" and can_release(s):
            return "released"
        if s.get("circle_reply") == "no":
            return "confirmed_scam"
        idx = int(s.get("contact_idx", 0))
        contacts = s.get("contacts") or []
        return "next" if idx + 1 < len(contacts) else "held_no_reply"

    graph = StateGraph(HoldState)
    graph.add_node("codeword", n_codeword)
    graph.add_node("notify", n_notify)
    graph.add_node("await", n_await)
    graph.add_node("next", n_next)
    graph.add_node("released", n_released)
    graph.add_node("confirmed_scam", n_confirmed_scam)
    graph.add_node("held_no_reply", n_held_no_reply)
    graph.add_node("cooling_off", n_cooling)
    graph.add_node("handover", n_handover)

    graph.add_edge(START, "codeword")
    graph.add_conditional_edges(
        "codeword",
        route_code,
        {"released": "released", "notify": "notify"},
    )
    graph.add_edge("notify", "await")
    graph.add_conditional_edges(
        "await",
        route_reply,
        {
            "released": "released",
            "confirmed_scam": "confirmed_scam",
            "next": "next",
            "held_no_reply": "held_no_reply",
        },
    )
    graph.add_edge("next", "notify")
    graph.add_edge("released", END)
    graph.add_edge("confirmed_scam", "cooling_off")
    graph.add_edge("held_no_reply", "cooling_off")
    graph.add_edge("cooling_off", "handover")
    graph.add_edge("handover", END)

    return graph.compile(checkpointer=InMemorySaver())
