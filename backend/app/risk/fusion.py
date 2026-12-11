"""Uncertainty-aware fusion, noisy-OR cue aggregation, and deterministic guardrails (SP)."""

from __future__ import annotations

from collections.abc import Mapping

from app.risk.stage_tracker import ScriptStageTracker
from app.risk.taxonomy_loader import load_taxonomy
from app.shared.interfaces import (
    CodewordResult,
    LaneScore,
    LanesSnapshot,
    ReasonItem,
    RiskLevel,
    StageInfo,
)


def noisy_or(cue_probs: Mapping[str, float], weights: Mapping[str, float]) -> float:
    """Compute noisy-OR aggregation: 1 - prod(1 - w_i * match_conf_i)."""
    survival = 1.0
    for cue, match_conf in cue_probs.items():
        w = float(weights.get(cue, 0.0))
        p = max(0.0, min(1.0, w * float(match_conf)))
        survival *= 1.0 - p
    return max(0.0, min(1.0, 1.0 - survival))


class FusionEngine:
    """Reliability-weighted 3-lane fusion with deterministic safety guardrails."""

    def __init__(self) -> None:
        self._taxonomy = load_taxonomy()
        fusion_cfg = self._taxonomy["fusion"]
        self._weights: dict[str, float] = {
            "audio": float(fusion_cfg["weights"]["audio"]),
            "conversation": float(fusion_cfg["weights"]["conversation"]),
            "context": float(fusion_cfg["weights"]["context"]),
        }
        thresholds = fusion_cfg["thresholds"]
        self._low_max = float(thresholds["low_max"])
        self._caution_max = float(thresholds["caution_max"])
        self._high_max = float(thresholds["high_max"])
        self._cues_cfg: dict[str, dict] = self._taxonomy["cues"]
        self._ctx_reasons_cfg: dict[str, dict] = self._taxonomy["context_reasons"]
        self._stage_tracker = ScriptStageTracker()

    def score_to_level(self, score: float) -> RiskLevel:
        """Map fused score in [0, 1] to canonical RiskLevel."""
        if score < self._low_max:
            return "low"
        if score < self._caution_max:
            return "caution"
        if score < self._high_max:
            return "high"
        return "critical"

    def fuse(
        self,
        audio: LaneScore,
        conversation: LaneScore,
        context: LaneScore,
        detected_cues: Mapping[str, float],
        context_flags: list[str],
        codeword_result: CodewordResult | None = None,
    ) -> tuple[RiskLevel, float, float, LanesSnapshot, list[ReasonItem], StageInfo, bool]:
        """Fuse lane scores and reliabilities into level, score, confidence, reasons, stage, and hold flag."""
        lanes = LanesSnapshot(audio=audio, conversation=conversation, context=context)

        # Reliability-weighted average across available lanes
        w_a = self._weights["audio"] * audio.reliability
        w_b = self._weights["conversation"] * conversation.reliability
        w_c = self._weights["context"] * context.reliability
        denom = w_a + w_b + w_c

        if denom > 0.0:
            fused_score = (w_a * audio.score + w_b * conversation.score + w_c * context.score) / denom
        else:
            fused_score = 0.0

        total_weight = sum(self._weights.values()) or 1.0
        confidence = denom / total_weight

        cue_names = set(detected_cues.keys())

        # Deterministic guardrails
        # 1. OTP + urgency or secrecy must reach High even without audio detection
        has_otp = "otp" in cue_names
        has_pressure = bool(cue_names & {"urgency", "secrecy"})
        if has_otp and has_pressure:
            fused_score = max(fused_score, 0.62)
            confidence = max(confidence, 0.72)

        # 2. Arrest threat + payment ask must reach Critical
        has_arrest = "arrest_threat" in cue_names
        has_payment = bool(cue_names & {"money", "otp", "cash_courier"})
        if has_arrest and has_payment:
            fused_score = max(fused_score, 0.82)
            confidence = max(confidence, 0.85)

        # 3. Codeword mismatch or refusal must reach Critical
        if codeword_result in {"mismatch", "refused"}:
            fused_score = max(fused_score, 0.92)
            confidence = max(confidence, 0.95)

        fused_score = round(max(0.0, min(1.0, fused_score)), 4)
        confidence = round(max(0.0, min(1.0, confidence)), 4)
        level = self.score_to_level(fused_score)

        # Build explainable reasons ordered by cue weight desc, then context flags
        reasons: list[ReasonItem] = []
        sorted_cues = sorted(
            (c for c in cue_names if c in self._cues_cfg),
            key=lambda c: float(self._cues_cfg[c]["w"]),
            reverse=True,
        )
        for cue in sorted_cues:
            cfg = self._cues_cfg[cue]
            reasons.append(ReasonItem(code=cue, text_key=str(cfg["text_key"])))

        for flag in context_flags:
            cfg = self._ctx_reasons_cfg.get(flag)
            if cfg is not None:
                reasons.append(ReasonItem(code=flag, text_key=str(cfg["text_key"])))

        if codeword_result == "mismatch":
            reasons.insert(0, ReasonItem(code="codeword_mismatch", text_key="reason.codeword_mismatch"))
        elif codeword_result == "refused":
            reasons.insert(0, ReasonItem(code="codeword_refused", text_key="reason.codeword_refused"))

        stage = self._stage_tracker.evaluate(cue_names)
        hold_recommended = level in {"high", "critical"}

        return level, fused_score, confidence, lanes, reasons, stage, hold_recommended
