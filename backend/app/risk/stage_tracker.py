"""Script-Stage Tracker using frozen contracts/taxonomy.json (SP)."""

from __future__ import annotations

from collections.abc import Iterable

from app.risk.taxonomy_loader import load_taxonomy
from app.shared.interfaces import StageInfo


class ScriptStageTracker:
    """Tracks 4-stage scam progression and classifies the active scam script."""

    def __init__(self) -> None:
        self._taxonomy = load_taxonomy()
        self._cues: dict[str, dict] = self._taxonomy["cues"]
        self._scripts: dict[str, list[str]] = self._taxonomy["scripts"]
        self._stages: dict[str, dict] = self._taxonomy["stages"]
        self._total_stages: int = len(self._stages) or 4

    def evaluate(self, detected_cues: Iterable[str]) -> StageInfo:
        """Compute current scam stage (1..4) and best matching script from detected cues."""
        cue_set = {c for c in detected_cues if c in self._cues}
        if not cue_set:
            return StageInfo(script=None, index=0, total=self._total_stages)

        # Highest stage reached across matched cues
        max_stage = max(int(self._cues[c]["stage"]) for c in cue_set)

        # Score each canonical scam script by matched cues weighted by cue weight and signature specificity
        best_script: str | None = None
        best_score = 0.0

        # Signature cue bonuses distinguish scripts sharing authority+urgency
        signature_cues = {
            "digital_arrest": {"arrest_threat", "stay_on_line"},
            "family_emergency": {"family_claim"},
            "bank_otp": {"otp"},
            "courier_cash": {"cash_courier"},
        }

        for script_name, script_cues in self._scripts.items():
            target = set(script_cues)
            matched = cue_set & target
            if not matched:
                continue
            recall = len(matched) / len(target)
            weighted_overlap = sum(float(self._cues[c]["w"]) for c in matched)
            sig_bonus = 0.35 * len(cue_set & signature_cues.get(script_name, set()))
            score = recall + weighted_overlap + sig_bonus
            if score > best_score:
                best_score = score
                best_script = script_name

        return StageInfo(
            script=best_script,
            index=max_stage,
            total=self._total_stages,
        )
