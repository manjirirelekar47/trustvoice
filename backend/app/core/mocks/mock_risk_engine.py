"""Mock RiskEngine and no-op AuditLog stub for Hour-0 development (MR)."""

from __future__ import annotations

from typing import Any

from app.shared.event_bus import EventBus, event_bus
from app.shared.interfaces import (
    LaneScore,
    LanesSnapshot,
    QuickCheckAnswers,
    ReasonItem,
    RiskLevel,
    RiskUpdate,
    SessionMeta,
    SessionSummary,
    StageInfo,
    VerifyResult,
)

# Scripted timeline steps (t_ms threshold -> RiskUpdate parameters)
_SCRIPTED_TIMELINE: list[dict[str, Any]] = [
    {
        "t_ms": 1500,
        "level": "low",
        "score": 0.18,
        "confidence": 0.62,
        "audio": (0.12, 0.30),
        "conversation": (0.18, 0.75),
        "context": (0.30, 0.60),
        "reasons": [ReasonItem(code="authority", text_key="reason.authority")],
        "stage": StageInfo(script="digital_arrest", index=1, total=4),
        "hold_recommended": False,
    },
    {
        "t_ms": 4500,
        "level": "caution",
        "score": 0.42,
        "confidence": 0.74,
        "audio": (0.28, 0.35),
        "conversation": (0.48, 0.82),
        "context": (0.30, 0.80),
        "reasons": [
            ReasonItem(code="authority", text_key="reason.authority"),
            ReasonItem(code="urgency", text_key="reason.urgency"),
        ],
        "stage": StageInfo(script="digital_arrest", index=2, total=4),
        "hold_recommended": False,
    },
    {
        "t_ms": 9000,
        "level": "high",
        "score": 0.71,
        "confidence": 0.82,
        "audio": (0.40, 0.30),
        "conversation": (0.82, 0.85),
        "context": (0.50, 1.00),
        "reasons": [
            ReasonItem(code="otp", text_key="reason.otp"),
            ReasonItem(code="secrecy", text_key="reason.secrecy"),
        ],
        "stage": StageInfo(script="digital_arrest", index=3, total=4),
        "hold_recommended": True,
    },
]


class MockRiskEngine:
    """Deterministic scripted RiskEngine emitting `RiskUpdate` events on EventBus."""

    def __init__(self, bus: EventBus = event_bus) -> None:
        self._bus = bus
        self._sessions: dict[str, dict[str, Any]] = {}

    async def start_session(self, session_id: str, mode: str, meta: SessionMeta) -> None:
        """Initialize mock session state and emit baseline low update."""
        self._sessions[session_id] = {
            "mode": mode,
            "meta": meta,
            "step_idx": -1,
            "last_update": None,
        }
        await self._emit_step(session_id, 0)

    async def ingest_audio(self, session_id: str, pcm16: bytes, t_ms: int) -> None:
        """Advance scripted timeline based on elapsed audio timestamp `t_ms`."""
        state = self._sessions.get(session_id)
        if state is None or not pcm16:
            return
        for idx, step in enumerate(_SCRIPTED_TIMELINE):
            if t_ms >= step["t_ms"] and idx > state["step_idx"]:
                await self._emit_step(session_id, idx)

    async def ingest_quick_check(self, session_id: str, answers: QuickCheckAnswers) -> None:
        """Emit a mock RiskUpdate from 4-tap Quick Check answers."""
        high_ask = answers.ask in {"OTP-PIN", "money", "cash_handover"}
        level: RiskLevel = "high" if high_ask else "caution"
        score = 0.72 if high_ask else 0.34
        update = RiskUpdate(
            session_id=session_id,
            t_ms=0,
            level=level,
            score=score,
            confidence=0.80,
            lanes=LanesSnapshot(
                audio=LaneScore(score=0.0, reliability=0.0),
                conversation=LaneScore(score=score, reliability=0.90),
                context=LaneScore(score=0.30, reliability=1.0),
            ),
            reasons=[
                ReasonItem(code="otp" if high_ask else "urgency", text_key="reason.otp" if high_ask else "reason.urgency"),
                ReasonItem(code="secrecy", text_key="reason.secrecy"),
            ],
            stage=StageInfo(script="bank_otp" if high_ask else "family_emergency", index=4 if high_ask else 2, total=4),
            hold_recommended=high_ask,
        )
        state = self._sessions.setdefault(session_id, {"step_idx": 0, "last_update": None})
        state["last_update"] = update
        await self._bus.publish(session_id, update)

    async def apply_codeword_result(self, session_id: str, result: str) -> None:
        """Escalate mock session to critical when code word fails or is refused."""
        if result not in {"mismatch", "refused"}:
            return
        prev: RiskUpdate | None = self._sessions.get(session_id, {}).get("last_update")
        update = RiskUpdate(
            session_id=session_id,
            t_ms=prev.t_ms if prev else 9000,
            level="critical",
            score=0.92,
            confidence=0.95,
            lanes=prev.lanes
            if prev
            else LanesSnapshot(
                audio=LaneScore(score=0.40, reliability=0.30),
                conversation=LaneScore(score=0.85, reliability=0.90),
                context=LaneScore(score=0.50, reliability=1.0),
            ),
            reasons=prev.reasons if prev else [ReasonItem(code="secrecy", text_key="reason.secrecy")],
            stage=prev.stage if prev else StageInfo(script="digital_arrest", index=4, total=4),
            hold_recommended=True,
        )
        self._sessions.setdefault(session_id, {})["last_update"] = update
        await self._bus.publish(session_id, update)

    async def end_session(self, session_id: str) -> SessionSummary:
        """Return final SessionSummary for a closed mock session."""
        state = self._sessions.pop(session_id, {})
        last: RiskUpdate | None = state.get("last_update")
        if last is None:
            return SessionSummary(
                session_id=session_id,
                final_level="low",
                final_score=0.0,
                confidence=0.0,
            )
        return SessionSummary(
            session_id=session_id,
            final_level=last.level,
            final_score=last.score,
            confidence=last.confidence,
            reasons=last.reasons,
            stage=last.stage,
        )

    async def _emit_step(self, session_id: str, idx: int) -> None:
        step = _SCRIPTED_TIMELINE[idx]
        update = RiskUpdate(
            session_id=session_id,
            t_ms=step["t_ms"],
            level=step["level"],
            score=step["score"],
            confidence=step["confidence"],
            lanes=LanesSnapshot(
                audio=LaneScore(score=step["audio"][0], reliability=step["audio"][1]),
                conversation=LaneScore(score=step["conversation"][0], reliability=step["conversation"][1]),
                context=LaneScore(score=step["context"][0], reliability=step["context"][1]),
            ),
            reasons=step["reasons"],
            stage=step["stage"],
            hold_recommended=step["hold_recommended"],
        )
        self._sessions[session_id]["step_idx"] = idx
        self._sessions[session_id]["last_update"] = update
        await self._bus.publish(session_id, update)


class NoOpAuditLog:
    """No-op AuditLog stub for MR standalone runs without SP's audit module."""

    async def append(self, session_id: str, event: str, payload: dict[str, Any]) -> None:
        """Accept audit events without persisting."""
        _ = (session_id, event, payload)

    async def verify(self) -> VerifyResult:
        """Always report valid for empty no-op log."""
        return VerifyResult(valid=True, total_rows=0)
