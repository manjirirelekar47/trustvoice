"""Tests for LangGraph Safety Hold state machine and HoldManager concurrency/timers."""

from __future__ import annotations

import asyncio

import pytest

from app.core.mocks.mock_risk_engine import NoOpAuditLog
from app.core.orchestration.hold_graph import build_hold_graph
from app.core.orchestration.hold_manager import HoldManager
from app.shared.event_bus import EventBus
from app.shared.interfaces import Contact


class FakeTransport:
    """Records every Trusted Circle notification sent by `notify`."""

    def __init__(self) -> None:
        self.sent: list[tuple[str, str, str]] = []

    async def send_prompt(self, hold_id: str, contact: Contact, text_key: str) -> None:
        self.sent.append((hold_id, contact.id, text_key))


class MemoryAuditLog(NoOpAuditLog):
    """In-memory AuditLog recording sanitized events for assertions."""

    def __init__(self) -> None:
        self.entries: list[tuple[str, str, dict]] = []

    async def append(self, session_id: str, event: str, payload: dict) -> None:
        self.entries.append((session_id, event, payload))


def _contacts() -> list[Contact]:
    return [
        Contact(id="c1", name="Aarav", relation="Son", priority=0),
        Contact(id="c2", name="Meera", relation="Daughter", priority=1),
    ]


@pytest.mark.anyio
async def test_verified_codeword_releases_without_cooling_off() -> None:
    transport = FakeTransport()
    bus = EventBus()
    audit = MemoryAuditLog()
    manager = HoldManager(
        transport,
        bus,
        audit,
        verify_codeword_fn=lambda a: "match" if a.get("answer_text") == "lotus" else "mismatch",
        circle_timeout_s=0.1,
        cooling_off_s=0.1,
    )

    try:
        async with bus.subscription("sess-rel") as q:
            result = await manager.start_hold(
                hold_id="h-rel",
                session_id="sess-rel",
                risk_level="high",
                contacts=_contacts(),
            )
            assert result["__interrupt__"][0].value["type"] == "hold.codeword_request"
            e1 = await q.get()
            assert e1["status"] == "codeword"

            res2 = await manager.submit_codeword("h-rel", answer_text="lotus")
            assert res2 is not None
            assert res2["outcome"] == "released"
            e2 = await q.get()
            assert e2["status"] == "released"
            assert q.empty()

        # Verified release never notifies circle or enters cooling_off
        assert transport.sent == []
        events = [ev for _sid, ev, _payload in audit.entries]
        assert "hold.cooling_off" not in events
        assert "hold.released" in events
        # Plaintext codeword must never appear in audit payloads
        assert "lotus" not in str(audit.entries)
    finally:
        await manager.close()


@pytest.mark.anyio
async def test_timeout_escalates_then_no_triggers_confirmed_scam_and_cooling_off() -> None:
    transport = FakeTransport()
    bus = EventBus()
    audit = MemoryAuditLog()
    manager = HoldManager(
        transport,
        bus,
        audit,
        verify_codeword_fn=lambda _a: "mismatch",
        circle_timeout_s=0.05,
        cooling_off_s=0.05,
    )

    try:
        async with bus.subscription("sess-esc") as q:
            await manager.start_hold(
                hold_id="h-esc",
                session_id="sess-esc",
                risk_level="high",
                contacts=_contacts(),
            )
            assert (await q.get())["status"] == "codeword"

            # Mismatch -> notifies contact 0 (c1)
            await manager.submit_codeword("h-esc", answer_text="wrong")
            ev_await0 = await q.get()
            assert ev_await0["status"] == "awaiting_circle"
            assert ev_await0["escalation_idx"] == 0
            assert transport.sent == [("h-esc", "c1", "circle.prompt")]

            # Wait for contact 0 timeout -> escalates to contact 1 (c2)
            ev_await1 = await asyncio.wait_for(q.get(), timeout=1.0)
            assert ev_await1["status"] == "awaiting_circle"
            assert ev_await1["escalation_idx"] == 1
            assert transport.sent == [
                ("h-esc", "c1", "circle.prompt"),
                ("h-esc", "c2", "circle.prompt"),
            ]

            # Late "yes" for timed-out contact 0 MUST be ignored
            late_accepted = await manager.submit_circle_reply(
                "h-esc",
                reply="yes",
                expected_idx=0,
                token_valid=True,
                contact_id="c1",
            )
            assert late_accepted is False

            # Contact 1 taps "no" -> confirmed_scam -> cooling_off -> handover
            accepted_no = await manager.submit_circle_reply(
                "h-esc",
                reply="no",
                expected_idx=1,
                token_valid=True,
                contact_id="c2",
            )
            assert accepted_no is True

            ev_scam = await q.get()
            ev_cooling = await q.get()
            assert ev_scam["status"] == "confirmed_scam"
            assert ev_cooling["status"] == "cooling_off"

            # Late "yes" after escalation/cooling_off MUST be ignored
            late_after_scam = await manager.submit_circle_reply(
                "h-esc",
                reply="yes",
                expected_idx=1,
                token_valid=True,
                contact_id="c2",
            )
            assert late_after_scam is False

            ev_handover = await asyncio.wait_for(q.get(), timeout=1.0)
            assert ev_handover["status"] == "handover"
    finally:
        await manager.close()


@pytest.mark.anyio
async def test_all_timeouts_enter_held_no_reply_and_ignore_late_yes() -> None:
    transport = FakeTransport()
    bus = EventBus()
    audit = MemoryAuditLog()
    manager = HoldManager(
        transport,
        bus,
        audit,
        verify_codeword_fn=lambda _a: "match",
        circle_timeout_s=0.04,
        cooling_off_s=0.04,
    )

    try:
        async with bus.subscription("sess-crit") as q:
            # Critical level bypasses codeword match straight to Trusted Circle
            await manager.start_hold(
                hold_id="h-crit",
                session_id="sess-crit",
                risk_level="critical",
                contacts=[Contact(id="c1", name="Aarav", priority=0)],
            )
            assert (await q.get())["status"] == "codeword"

            await manager.submit_codeword("h-crit", answer_text="correct-but-critical")
            ev_await = await q.get()
            assert ev_await["status"] == "awaiting_circle"

            ev_no_reply = await asyncio.wait_for(q.get(), timeout=1.0)
            ev_cooling = await asyncio.wait_for(q.get(), timeout=1.0)
            assert ev_no_reply["status"] == "held_no_reply"
            assert ev_cooling["status"] == "cooling_off"

            # Late "yes" after timeout must be ignored
            assert (
                await manager.submit_circle_reply(
                    "h-crit",
                    reply="yes",
                    expected_idx=0,
                    token_valid=True,
                    contact_id="c1",
                )
                is False
            )

            ev_handover = await asyncio.wait_for(q.get(), timeout=1.0)
            assert ev_handover["status"] == "handover"
    finally:
        await manager.close()


@pytest.mark.anyio
async def test_notify_is_idempotent_on_hold_and_contact_idx() -> None:
    transport = FakeTransport()
    graph = build_hold_graph(transport, verify_codeword_fn=lambda _a: "mismatch", cooling_seconds=1)
    cfg = {"configurable": {"thread_id": "h-idem"}}

    await graph.ainvoke(
        {
            "hold_id": "h-idem",
            "session_id": "s-idem",
            "risk_level": "high",
            "contacts": [Contact(id="c1", name="Aarav", priority=0).model_dump()],
            "codeword": "pending",
            "contact_idx": 0,
        },
        cfg,
    )
    from langgraph.types import Command

    # Resume codeword -> runs notify(0) once -> interrupts in await(0)
    await graph.ainvoke(Command(resume={"answer_text": "bad"}), cfg)
    assert len(transport.sent) == 1

    # Resume await with "no" -> goes directly to confirmed_scam -> cooling_off (never re-runs notify(0))
    res = await graph.ainvoke(Command(resume={"reply": "no", "token_valid": True}), cfg)
    assert len(transport.sent) == 1
    assert res["outcome"] == "confirmed_scam"
