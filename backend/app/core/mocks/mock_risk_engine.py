"""Mock RiskEngine (scripted scenarios + taxonomy Quick Check) and NoOpAuditLog (MR)."""

from __future__ import annotations

import asyncio
import json
from collections.abc import Iterable
from functools import lru_cache
from pathlib import Path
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
    TranscriptPartial,
    VerifyResult,
)

_TAXONOMY_PATH = Path(__file__).resolve().parents[4] / "contracts" / "taxonomy.json"

_SCENARIO_TIMELINES: dict[str, list[dict[str, Any]]] = {
    "digital_arrest": [
        {
            "t_ms": 1500,
            "transcript": "Hello, this is Mumbai Cyber Crime branch calling about a seized FedEx parcel.",
            "level": "low",
            "score": 0.18,
            "confidence": 0.65,
            "audio": (0.12, 0.30),
            "conversation": (0.20, 0.78),
            "context": (0.30, 0.60),
            "reasons": [ReasonItem(code="authority", text_key="reason.authority")],
            "stage": StageInfo(script="digital_arrest", index=1, total=4),
            "hold_recommended": False,
        },
        {
            "t_ms": 4500,
            "transcript": "There is a digital arrest warrant in your name. Do not disconnect or tell anyone.",
            "level": "caution",
            "score": 0.46,
            "confidence": 0.78,
            "audio": (0.28, 0.35),
            "conversation": (0.56, 0.84),
            "context": (0.30, 0.80),
            "reasons": [
                ReasonItem(code="authority", text_key="reason.authority"),
                ReasonItem(code="arrest_threat", text_key="reason.arrest_threat"),
                ReasonItem(code="secrecy", text_key="reason.secrecy"),
            ],
            "stage": StageInfo(script="digital_arrest", index=3, total=4),
            "hold_recommended": False,
        },
        {
            "t_ms": 9000,
            "transcript": "Transfer the verification deposit now and share the OTP to clear your Aadhaar.",
            "level": "high",
            "score": 0.71,
            "confidence": 0.82,
            "audio": (0.40, 0.30),
            "conversation": (0.82, 0.85),
            "context": (0.50, 1.00),
            "reasons": [
                ReasonItem(code="otp", text_key="reason.otp"),
                ReasonItem(code="secrecy", text_key="reason.secrecy"),
                ReasonItem(code="arrest_threat", text_key="reason.arrest_threat"),
            ],
            "stage": StageInfo(script="digital_arrest", index=3, total=4),
            "hold_recommended": True,
        },
    ],
    "family_emergency": [
        {
            "t_ms": 1500,
            "transcript": "Ma, it is me, my phone broke and I am calling from a friend's number.",
            "level": "low",
            "score": 0.22,
            "confidence": 0.68,
            "audio": (0.25, 0.30),
            "conversation": (0.20, 0.76),
            "context": (0.50, 1.00),
            "reasons": [ReasonItem(code="family_claim", text_key="reason.family_claim")],
            "stage": StageInfo(script="family_emergency", index=1, total=4),
            "hold_recommended": False,
        },
        {
            "t_ms": 4500,
            "transcript": "I had an accident and need urgent hospital money, please do not tell Papa yet.",
            "level": "caution",
            "score": 0.48,
            "confidence": 0.80,
            "audio": (0.35, 0.35),
            "conversation": (0.58, 0.82),
            "context": (0.50, 1.00),
            "reasons": [
                ReasonItem(code="family_claim", text_key="reason.family_claim"),
                ReasonItem(code="urgency", text_key="reason.urgency"),
                ReasonItem(code="secrecy", text_key="reason.secrecy"),
            ],
            "stage": StageInfo(script="family_emergency", index=3, total=4),
            "hold_recommended": False,
        },
        {
            "t_ms": 8500,
            "transcript": "Send 25000 rupees by UPI right now to the clinic number before surgery starts.",
            "level": "high",
            "score": 0.73,
            "confidence": 0.84,
            "audio": (0.45, 0.35),
            "conversation": (0.80, 0.86),
            "context": (0.50, 1.00),
            "reasons": [
                ReasonItem(code="money", text_key="reason.money"),
                ReasonItem(code="secrecy", text_key="reason.secrecy"),
                ReasonItem(code="urgency", text_key="reason.urgency"),
            ],
            "stage": StageInfo(script="family_emergency", index=4, total=4),
            "hold_recommended": True,
        },
    ],
    "genuine_urgent": [
        {
            "t_ms": 1500,
            "transcript": "Aunty, this is Rohan calling from City Hospital reception, your son's battery died.",
            "level": "low",
            "score": 0.21,
            "confidence": 0.70,
            "audio": (0.05, 0.35),
            "conversation": (0.20, 0.82),
            "context": (0.30, 0.80),
            "reasons": [ReasonItem(code="family_claim", text_key="reason.family_claim")],
            "stage": StageInfo(script="family_emergency", index=1, total=4),
            "hold_recommended": False,
        },
        {
            "t_ms": 4500,
            "transcript": "Please come quickly to Ward 3, no payment or OTP needed, just bring his ID card.",
            "level": "caution",
            "score": 0.34,
            "confidence": 0.80,
            "audio": (0.05, 0.35),
            "conversation": (0.36, 0.85),
            "context": (0.30, 1.00),
            "reasons": [
                ReasonItem(code="family_claim", text_key="reason.family_claim"),
                ReasonItem(code="urgency", text_key="reason.urgency"),
            ],
            "stage": StageInfo(script="family_emergency", index=2, total=4),
            "hold_recommended": False,
        },
    ],
}

_LEVEL_ORDER: dict[RiskLevel, int] = {
    "low": 0,
    "caution": 1,
    "high": 2,
    "critical": 3,
}


@lru_cache(maxsize=1)
def _load_taxonomy() -> dict[str, Any]:
    return json.loads(_TAXONOMY_PATH.read_text(encoding="utf-8"))


def _noisy_or(weights: Iterable[float]) -> float:
    prod = 1.0
    for w in weights:
        prod *= 1.0 - max(0.0, min(1.0, float(w)))
    return 1.0 - prod


def _bucket_level(score: float, thresholds: dict[str, float]) -> RiskLevel:
    if score < thresholds.get("low_max", 0.25):
        return "low"
    if score < thresholds.get("caution_max", 0.50):
        return "caution"
    if score < thresholds.get("high_max", 0.75):
        return "high"
    return "critical"


def _max_level(a: RiskLevel, b: RiskLevel) -> RiskLevel:
    return a if _LEVEL_ORDER[a] >= _LEVEL_ORDER[b] else b


def _apply_guardrails(level: RiskLevel, cues: set[str]) -> RiskLevel:
    if "arrest_threat" in cues and bool(cues & {"otp", "money", "cash_courier"}):
        return "critical"
    if "otp" in cues and bool(cues & {"urgency", "secrecy"}):
        level = _max_level(level, "high")
    if bool(cues & {"money", "cash_courier"}) and "secrecy" in cues:
        level = _max_level(level, "high")
    if cues == {"urgency"}:
        return "caution" if _LEVEL_ORDER[level] > _LEVEL_ORDER["caution"] else level
    return level


def _infer_stage(cues: set[str], taxonomy: dict[str, Any]) -> StageInfo:
    cue_defs = taxonomy.get("cues", {})
    highest_stage = max((int(cue_defs[c]["stage"]) for c in cues if c in cue_defs), default=0)

    best_script: str | None = None
    best_overlap = 0
    for script_name, script_cues in taxonomy.get("scripts", {}).items():
        overlap = len(cues.intersection(script_cues))
        if overlap > best_overlap:
            best_overlap = overlap
            best_script = script_name

    return StageInfo(script=best_script, index=highest_stage, total=4)


class MockRiskEngine:
    """Scripted RiskEngine supporting `digital_arrest`, `family_emergency`, `genuine_urgent`, and Quick Check."""

    def __init__(
        self,
        bus: EventBus = event_bus,
        *,
        scenario_step_delay_s: float = 0.05,
    ) -> None:
        self._bus = bus
        self._scenario_step_delay_s = scenario_step_delay_s
        self._sessions: dict[str, dict[str, Any]] = {}
        self._scenario_tasks: dict[str, asyncio.Task[None]] = {}

    async def start_session(self, session_id: str, mode: str, meta: SessionMeta) -> None:
        """Initialize mock session and begin scripted playback if in scenario mode."""
        scenario_id = meta.scenario_id or "digital_arrest"
        if scenario_id not in _SCENARIO_TIMELINES:
            scenario_id = "digital_arrest"

        self._cancel_scenario_task(session_id)
        self._sessions[session_id] = {
            "mode": mode,
            "meta": meta,
            "scenario_id": scenario_id,
            "step_idx": -1,
            "last_update": None,
        }

        if mode == "quick":
            return

        if mode == "scenario":
            self._scenario_tasks[session_id] = asyncio.create_task(
                self._play_scenario(session_id, scenario_id)
            )
            return

        # mode == "live": emit initial baseline step; ingest_audio advances further steps
        await self._emit_step(session_id, scenario_id, 0)

    async def ingest_audio(self, session_id: str, pcm16: bytes, t_ms: int) -> None:
        """Advance scripted timeline based on elapsed audio timestamp `t_ms`."""
        state = self._sessions.get(session_id)
        if state is None or not pcm16 or state["mode"] == "scenario":
            return
        timeline = _SCENARIO_TIMELINES[state["scenario_id"]]
        for idx, step in enumerate(timeline):
            if t_ms >= step["t_ms"] and idx > state["step_idx"]:
                await self._emit_step(session_id, state["scenario_id"], idx)

    async def ingest_quick_check(self, session_id: str, answers: QuickCheckAnswers) -> None:
        """Score 4-tap Quick Check using `contracts/taxonomy.json` with audio weight 0."""
        taxonomy = _load_taxonomy()
        qc = taxonomy["quick_check"]

        cues: set[str] = set()
        ctx_keys: set[str] = set()

        def _lookup(mapping: dict[str, Any], raw: str) -> dict[str, Any]:
            if raw in mapping:
                return mapping[raw]
            norm = raw.strip().lower().replace(" ", "_")
            for k, v in mapping.items():
                if k.lower().replace(" ", "_") == norm:
                    return v
            return {}

        cues.update(_lookup(qc["who"], answers.who).get("cues", []))
        cues.update(_lookup(qc["ask"], answers.ask).get("cues", []))

        behaviours = (
            [answers.behaviour] if isinstance(answers.behaviour, str) else list(answers.behaviour)
        )
        for item in behaviours:
            cues.update(_lookup(qc["behaviour"], item).get("cues", []))

        ctx_keys.update(_lookup(qc["origin"], answers.origin).get("context", []))

        cue_defs = taxonomy["cues"]
        ctx_defs = taxonomy["context"]
        conv_score = _noisy_or(cue_defs[c]["w"] for c in cues if c in cue_defs)
        ctx_score = _noisy_or(ctx_defs[k] for k in ctx_keys if k in ctx_defs)

        weights = taxonomy["fusion"]["weights"]
        w_conv = float(weights["conversation"])
        w_ctx = float(weights["context"])
        w_total = float(weights["audio"]) + w_conv + w_ctx

        den = w_conv + w_ctx
        score = round((w_conv * conv_score + w_ctx * ctx_score) / den if den else 0.0, 4)
        confidence = round(den / w_total if w_total else 0.0, 4)

        raw_level = _bucket_level(score, taxonomy["fusion"]["thresholds"])
        level = _apply_guardrails(raw_level, cues)

        reasons = [
            ReasonItem(code=c, text_key=cue_defs[c]["text_key"])
            for c in sorted(cues)
            if c in cue_defs
        ]
        if not reasons:
            for k in sorted(ctx_keys):
                ctx_reason = taxonomy.get("context_reasons", {}).get(k)
                if ctx_reason:
                    reasons.append(ReasonItem(code=k, text_key=ctx_reason["text_key"]))

        stage = _infer_stage(cues, taxonomy)
        update = RiskUpdate(
            session_id=session_id,
            t_ms=0,
            level=level,
            score=score,
            confidence=confidence,
            lanes=LanesSnapshot(
                audio=LaneScore(score=0.0, reliability=0.0),
                conversation=LaneScore(score=round(conv_score, 4), reliability=1.0),
                context=LaneScore(score=round(ctx_score, 4), reliability=1.0),
            ),
            reasons=reasons,
            stage=stage,
            hold_recommended=level in {"high", "critical"},
        )
        state = self._sessions.setdefault(
            session_id,
            {"mode": "quick", "scenario_id": "digital_arrest", "step_idx": 0, "last_update": None},
        )
        state["last_update"] = update
        await self._bus.publish(session_id, update)

    async def apply_codeword_result(self, session_id: str, result: str) -> None:
        """Apply guardrail 4: codeword mismatch or refusal escalates to `critical`."""
        if result not in {"mismatch", "refused"}:
            return
        state = self._sessions.setdefault(
            session_id,
            {"mode": "live", "scenario_id": "digital_arrest", "step_idx": 0, "last_update": None},
        )
        prev: RiskUpdate | None = state.get("last_update")
        update = RiskUpdate(
            session_id=session_id,
            t_ms=prev.t_ms if prev else 9000,
            level="critical",
            score=max(prev.score, 0.88) if prev else 0.88,
            confidence=max(prev.confidence, 0.92) if prev else 0.92,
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
        state["last_update"] = update
        await self._bus.publish(session_id, update)

    async def end_session(self, session_id: str) -> SessionSummary:
        """Cancel any scenario task and return final SessionSummary."""
        self._cancel_scenario_task(session_id)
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

    def _cancel_scenario_task(self, session_id: str) -> None:
        task = self._scenario_tasks.pop(session_id, None)
        if task is not None and not task.done():
            task.cancel()

    async def _play_scenario(self, session_id: str, scenario_id: str) -> None:
        timeline = _SCENARIO_TIMELINES[scenario_id]
        try:
            for idx in range(len(timeline)):
                if idx > 0 and self._scenario_step_delay_s > 0:
                    await asyncio.sleep(self._scenario_step_delay_s)
                if session_id not in self._sessions:
                    return
                await self._emit_step(session_id, scenario_id, idx)
        except asyncio.CancelledError:
            return

    async def _emit_step(self, session_id: str, scenario_id: str, idx: int) -> None:
        step = _SCENARIO_TIMELINES[scenario_id][idx]
        state = self._sessions.get(session_id)
        if state is None:
            return

        lang = state["meta"].lang if state.get("meta") else "en"
        if step.get("transcript"):
            await self._bus.publish(
                session_id,
                TranscriptPartial(
                    t_ms=step["t_ms"],
                    text=step["transcript"],
                    lang=lang,
                ),
            )

        update = RiskUpdate(
            session_id=session_id,
            t_ms=step["t_ms"],
            level=step["level"],
            score=step["score"],
            confidence=step["confidence"],
            lanes=LanesSnapshot(
                audio=LaneScore(score=step["audio"][0], reliability=step["audio"][1]),
                conversation=LaneScore(
                    score=step["conversation"][0], reliability=step["conversation"][1]
                ),
                context=LaneScore(score=step["context"][0], reliability=step["context"][1]),
            ),
            reasons=step["reasons"],
            stage=step["stage"],
            hold_recommended=step["hold_recommended"],
        )
        state["step_idx"] = idx
        state["last_update"] = update
        await self._bus.publish(session_id, update)


class NoOpAuditLog:
    """No-op AuditLog stub for MR standalone runs without SP's audit module."""

    async def append(self, session_id: str, event: str, payload: dict[str, Any]) -> None:
        """Accept audit events without persisting."""
        _ = (session_id, event, payload)

    async def verify(self) -> VerifyResult:
        """Always report valid for empty no-op log."""
        return VerifyResult(valid=True, total_rows=0)
