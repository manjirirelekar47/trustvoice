"""Lane B: Multilingual conversation & scam-cue analysis (SP)."""

from __future__ import annotations

from collections.abc import Mapping

from app.risk.fusion import noisy_or
from app.risk.lexicon.matcher import ScamCueMatcher
from app.risk.taxonomy_loader import load_taxonomy
from app.shared.interfaces import LaneScore


class ConversationLane:
    """Scores transcripts and Quick Check cues via Noisy-OR over taxonomy weights."""

    def __init__(self, matcher: ScamCueMatcher | None = None) -> None:
        self._matcher = matcher or ScamCueMatcher()
        taxonomy = load_taxonomy()
        self._cue_weights: dict[str, float] = {
            name: float(cfg["w"]) for name, cfg in taxonomy["cues"].items()
        }

    def detect_cues(self, text: str) -> dict[str, float]:
        """Extract scam cues and confidence scores from text."""
        return self._matcher.detect(text)

    def score_cues(
        self,
        cue_probs: Mapping[str, float],
        *,
        has_input: bool = True,
        reliability_override: float | None = None,
    ) -> LaneScore:
        """Aggregate detected cues into a Conversation LaneScore via Noisy-OR."""
        if not cue_probs:
            rel = reliability_override if reliability_override is not None else (0.75 if has_input else 0.25)
            return LaneScore(score=0.0, reliability=round(rel, 4))

        score = noisy_or(cue_probs, self._cue_weights)
        # Higher reliability when multiple cues or high-confidence matches are observed
        max_match = max(cue_probs.values())
        default_rel = min(0.95, 0.72 + 0.13 * max_match + 0.03 * min(len(cue_probs), 4))
        rel = reliability_override if reliability_override is not None else default_rel
        return LaneScore(score=round(score, 4), reliability=round(max(0.0, min(1.0, rel)), 4))

    def analyze_text(
        self,
        text: str,
        cumulative_cues: dict[str, float] | None = None,
    ) -> tuple[LaneScore, dict[str, float]]:
        """Detect cues in `text`, merge with `cumulative_cues`, and score Conversation lane."""
        new_cues = self.detect_cues(text)
        merged = dict(cumulative_cues or {})
        for cue, conf in new_cues.items():
            merged[cue] = max(merged.get(cue, 0.0), conf)
        has_input = bool(text and text.strip()) or bool(merged)
        return self.score_cues(merged, has_input=has_input), merged
