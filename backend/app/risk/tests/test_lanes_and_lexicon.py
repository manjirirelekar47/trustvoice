"""Tests for multilingual EN/HI/MR + romanised cue matcher and NetworkX ContextLane (SP)."""

from __future__ import annotations

from app.risk.lanes.context import ContextLane
from app.risk.lexicon.matcher import ScamCueMatcher
from app.shared.interfaces import SessionMeta


def test_multilingual_and_romanised_cues() -> None:
    matcher = ScamCueMatcher()

    en_cues = matcher.detect("Mumbai Crime Branch says digital arrest warrant issued, share the OTP.")
    assert {"authority", "arrest_threat", "otp"} <= set(en_cues.keys())

    hi_cues = matcher.detect("मैं सीबीआई से बोल रहा हूँ, किसी को मत बताना, तुरंत ओटीपी बताओ।")
    assert {"authority", "secrecy", "otp"} <= set(hi_cues.keys())

    mr_cues = matcher.detect("मी पोलीस बोलतोय, कोणालाही सांगू नका, लगेच पैसे पाठवा.")
    assert {"authority", "secrecy", "money"} <= set(mr_cues.keys())

    rom_cues = matcher.detect("Sir main CBI se bol raha hoon, kisi ko mat batana, turant paise transfer karo.")
    assert {"authority", "secrecy", "urgency", "money"} <= set(rom_cues.keys())


def test_rapidfuzz_noisy_asr_matching() -> None:
    matcher = ScamCueMatcher()
    cues = matcher.detect("There is a digitl arresst warrant and kisi ko mat btana.")
    assert "arrest_threat" in cues
    assert "secrecy" in cues


def test_negation_avoids_false_positive_on_genuine_call() -> None:
    matcher = ScamCueMatcher()
    cues = matcher.detect("Grandpa is at the hospital. No money or OTP is needed, never share OTP.")
    assert "otp" not in cues
    assert "money" not in cues


def test_networkx_context_lane_graph() -> None:
    ctx = ContextLane()
    lane, flags, graph = ctx.analyze(
        session_id="ctx-1",
        meta=SessionMeta(caller_number="+919900112233", local_time="2026-12-11T23:30:00+05:30"),
        active_cues={"family_claim"},
    )
    assert "unknown_number" in flags
    assert "odd_hour" in flags
    assert "known_person_new_number" in flags
    assert lane.score >= 0.70
    assert lane.reliability == 1.0
    assert graph.number_of_nodes() >= 5

    trusted_lane, trusted_flags, _ = ctx.analyze(
        session_id="ctx-2",
        meta=SessionMeta(caller_number="+919820011223", local_time="2026-12-11T15:00:00+05:30"),
        active_cues=set(),
    )
    assert trusted_flags == []
    assert trusted_lane.score == 0.0
    assert trusted_lane.reliability == 1.0
