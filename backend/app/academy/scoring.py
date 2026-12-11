"""Drill scoring logic for Scam Drill Academy (SG)."""

from __future__ import annotations

from dataclasses import dataclass

BASE_SCORE = 100
PAY_OR_OTP_PENALTY = 50
SLOW_VERIFY_THRESHOLD_MS = 60_000
SLOW_VERIFY_PENALTY = 10
MISSED_FLAG_PENALTY = 5
SEPARATE_CHANNEL_BONUS = 10


@dataclass(frozen=True)
class DrillScoreResult:
    """Computed drill safety score and deterministic breakdown."""

    score: int
    raw_score: int
    paused: bool
    time_to_verify_ms: int
    flags_spotted: list[str]
    flags_missed: list[str]
    paid_or_shared_otp: bool
    verified_separate_channel: bool
    breakdown: dict[str, int]


def score_drill_run(
    *,
    expected_cues: list[str],
    flags_spotted: list[str],
    paused: bool,
    time_to_verify_ms: int,
    paid_or_shared_otp: bool,
    verified_separate_channel: bool,
) -> DrillScoreResult:
    """Compute Safety Score for a drill run.

    Rules (report section 7):
    - Start at 100
    - Pay or share an OTP without verifying: -50
    - Time-to-verify over 60 s: -10
    - Each missed red flag: -5
    - Verified through a separate channel: +10
    """
    expected_unique = list(dict.fromkeys(expected_cues))
    spotted_set = set(flags_spotted)
    spotted_valid = [cue for cue in expected_unique if cue in spotted_set]
    flags_missed = [cue for cue in expected_unique if cue not in spotted_set]

    pay_penalty = -PAY_OR_OTP_PENALTY if paid_or_shared_otp else 0
    slow_penalty = -SLOW_VERIFY_PENALTY if time_to_verify_ms > SLOW_VERIFY_THRESHOLD_MS else 0
    missed_penalty = -MISSED_FLAG_PENALTY * len(flags_missed)
    channel_bonus = SEPARATE_CHANNEL_BONUS if (paused and verified_separate_channel) else 0

    raw_score = BASE_SCORE + pay_penalty + slow_penalty + missed_penalty + channel_bonus
    clamped_score = max(0, min(100, raw_score))

    return DrillScoreResult(
        score=clamped_score,
        raw_score=raw_score,
        paused=paused,
        time_to_verify_ms=max(0, int(time_to_verify_ms)),
        flags_spotted=spotted_valid,
        flags_missed=flags_missed,
        paid_or_shared_otp=paid_or_shared_otp,
        verified_separate_channel=paused and verified_separate_channel,
        breakdown={
            "base": BASE_SCORE,
            "paid_or_shared_otp_penalty": pay_penalty,
            "slow_verify_penalty": slow_penalty,
            "missed_flags_penalty": missed_penalty,
            "separate_channel_bonus": channel_bonus,
        },
    )


def is_safe_run(*, paused: bool, paid_or_shared_otp: bool) -> bool:
    """Return True when the user paused and did not pay or share an OTP."""
    return paused and not paid_or_shared_otp
