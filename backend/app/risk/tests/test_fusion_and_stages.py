"""Tests for uncertainty-aware fusion, guardrails, and Script-Stage Tracker (SP)."""

from __future__ import annotations

from app.risk.fusion import FusionEngine, noisy_or
from app.risk.stage_tracker import ScriptStageTracker
from app.shared.interfaces import LaneScore


def test_noisy_or_math() -> None:
    weights = {"otp": 0.55, "urgency": 0.20}
    score = noisy_or({"otp": 1.0, "urgency": 1.0}, weights)
    expected = 1.0 - (1.0 - 0.55) * (1.0 - 0.20)
    assert abs(score - expected) < 1e-6


def test_otp_plus_urgency_or_secrecy_reaches_high_without_audio() -> None:
    fusion = FusionEngine()
    for cue in ("urgency", "secrecy"):
        level, score, conf, lanes, reasons, stage, hold = fusion.fuse(
            audio=LaneScore(score=0.0, reliability=0.0),
            conversation=LaneScore(score=0.64, reliability=0.85),
            context=LaneScore(score=0.0, reliability=1.0),
            detected_cues={"otp": 1.0, cue: 1.0},
            context_flags=[],
        )
        assert level in {"high", "critical"}
        assert score >= 0.50
        assert hold is True
        assert lanes.audio.reliability == 0.0


def test_arrest_plus_payment_reaches_critical() -> None:
    fusion = FusionEngine()
    level, score, conf, _lanes, _reasons, stage, hold = fusion.fuse(
        audio=LaneScore(score=0.0, reliability=0.0),
        conversation=LaneScore(score=0.70, reliability=0.85),
        context=LaneScore(score=0.30, reliability=1.0),
        detected_cues={"authority": 1.0, "arrest_threat": 1.0, "money": 1.0},
        context_flags=["unknown_number"],
    )
    assert level == "critical"
    assert score >= 0.75
    assert hold is True
    assert stage.script == "digital_arrest"
    assert stage.index == 4


def test_codeword_mismatch_or_refused_reaches_critical() -> None:
    fusion = FusionEngine()
    for outcome in ("mismatch", "refused"):
        level, score, conf, _lanes, reasons, _stage, hold = fusion.fuse(
            audio=LaneScore(score=0.0, reliability=0.0),
            conversation=LaneScore(score=0.20, reliability=0.70),
            context=LaneScore(score=0.0, reliability=1.0),
            detected_cues={"family_claim": 1.0},
            context_flags=[],
            codeword_result=outcome,  # type: ignore[arg-type]
        )
        assert level == "critical"
        assert score >= 0.90
        assert conf >= 0.95
        assert hold is True
        assert reasons[0].code == f"codeword_{outcome}"


def test_graceful_degradation_when_all_lanes_unreliable() -> None:
    fusion = FusionEngine()
    level, score, conf, _lanes, _reasons, stage, hold = fusion.fuse(
        audio=LaneScore(score=0.0, reliability=0.0),
        conversation=LaneScore(score=0.0, reliability=0.0),
        context=LaneScore(score=0.0, reliability=0.0),
        detected_cues={},
        context_flags=[],
    )
    assert level == "low"
    assert score == 0.0
    assert conf < 0.50
    assert hold is False
    assert stage.index == 0
    assert stage.script is None


def test_stage_tracker_progression_and_scripts() -> None:
    tracker = ScriptStageTracker()
    assert tracker.evaluate([]).index == 0
    s1 = tracker.evaluate(["authority"])
    assert s1.index == 1
    s2 = tracker.evaluate(["authority", "arrest_threat"])
    assert s2.index == 2
    assert s2.script == "digital_arrest"
    s4 = tracker.evaluate(["family_claim", "urgency", "secrecy", "money"])
    assert s4.index == 4
    assert s4.total == 4
    assert s4.script == "family_emergency"
