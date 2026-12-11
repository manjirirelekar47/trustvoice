"""Adaptive drill selector for Scam Drill Academy (SG)."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from typing import Any

from app.academy.scoring import is_safe_run


@dataclass(frozen=True)
class AdaptiveRecommendation:
    """Adaptive next-drill recommendation based on missed flags and safe-run streak."""

    drill_id: str
    targeted_flags: list[str]
    recommended_difficulty: int
    consecutive_safe_runs: int
    missed_flag_counts: dict[str, int]
    reason_key: str


def compute_safe_streak(runs: list[dict[str, Any]]) -> int:
    """Count trailing consecutive safe runs from chronological (oldest->newest) run list."""
    streak = 0
    for run in reversed(runs):
        if is_safe_run(
            paused=bool(run.get("paused", False)),
            paid_or_shared_otp=bool(run.get("paid_or_shared_otp", False)),
        ):
            streak += 1
        else:
            break
    return streak


def select_next_drill(
    drills: list[dict[str, Any]],
    runs: list[dict[str, Any]],
) -> AdaptiveRecommendation:
    """Pick the drill covering the most missed flag IDs; raise difficulty after two safe runs.

    `runs` must be ordered chronologically (oldest first, newest last).
    """
    if not drills:
        raise ValueError("drills list must not be empty")

    missed_counts: Counter[str] = Counter()
    attempted_counts: Counter[str] = Counter()
    last_drill_id: str | None = None

    for run in runs:
        drill_id = str(run.get("drill_id", ""))
        if drill_id:
            attempted_counts[drill_id] += 1
            last_drill_id = drill_id
        for flag in run.get("flags_missed", []) or []:
            missed_counts[str(flag)] += 1

    consecutive_safe = compute_safe_streak(runs)
    # After two safe runs, raise difficulty (1 -> 2 -> 3 max)
    recommended_difficulty = min(3, 1 + (consecutive_safe // 2))

    if sum(missed_counts.values()) > 0:
        best_drill = drills[0]
        best_rank: tuple[int, int, int, int, int] = (-1, -1, -1, -1, -1)
        best_targeted: list[str] = []

        for idx, drill in enumerate(drills):
            cues = [str(c) for c in drill.get("cues", [])]
            overlap = [c for c in cues if missed_counts.get(c, 0) > 0]
            distinct_covered = len(overlap)
            total_missed_weight = sum(missed_counts[c] for c in overlap)
            not_last = 1 if drill["id"] != last_drill_id else 0
            diff_match = 1 if int(drill.get("base_difficulty", 1)) <= recommended_difficulty else 0
            rank = (
                distinct_covered,
                total_missed_weight,
                not_last,
                diff_match,
                -idx,
            )
            if rank > best_rank:
                best_rank = rank
                best_drill = drill
                best_targeted = overlap

        reason_key = "missed_flags" if best_targeted else (
            "escalated_difficulty" if recommended_difficulty > 1 else "starter"
        )
        return AdaptiveRecommendation(
            drill_id=str(best_drill["id"]),
            targeted_flags=best_targeted,
            recommended_difficulty=recommended_difficulty,
            consecutive_safe_runs=consecutive_safe,
            missed_flag_counts=dict(missed_counts),
            reason_key=reason_key,
        )

    # No missed flags yet: prefer unattempted drills, matching difficulty when escalated
    def _starter_key(item: tuple[int, dict[str, Any]]) -> tuple[int, int, int, int]:
        idx, drill = item
        drill_id = str(drill["id"])
        not_last = 0 if drill_id == last_drill_id else 1
        attempts = attempted_counts.get(drill_id, 0)
        diff_distance = abs(int(drill.get("base_difficulty", 1)) - recommended_difficulty)
        return (attempts, diff_distance, -not_last, idx)

    _, chosen = min(enumerate(drills), key=_starter_key)
    reason_key = "escalated_difficulty" if recommended_difficulty > 1 else "starter"

    return AdaptiveRecommendation(
        drill_id=str(chosen["id"]),
        targeted_flags=[],
        recommended_difficulty=recommended_difficulty,
        consecutive_safe_runs=consecutive_safe,
        missed_flag_counts={},
        reason_key=reason_key,
    )
