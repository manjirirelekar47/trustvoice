"""Multilingual EN/HI/MR and romanised scam-cue detector using lexicons, regex, and RapidFuzz (SP)."""

from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml
from rapidfuzz import fuzz

LEXICON_PATH = Path(__file__).resolve().parent / "scam_cues.yaml"

# Negation prefixes that cancel financial/credential cues when someone explicitly says
# e.g. "no money needed", "never share OTP", "do not transfer money"
_NEGATION_RE = re.compile(
    r"(?:\b(?:no|not|never|don'?t|do\s+not|without|nahi|mat|naahi|nako)\b[\w\s]{0,18})$",
    re.IGNORECASE,
)
_NEGATION_SENSITIVE_CUES = {"otp", "money", "cash_courier"}


@lru_cache(maxsize=1)
def load_lexicon() -> dict[str, Any]:
    """Load and cache multilingual scam-cue lexicon."""
    return yaml.safe_load(LEXICON_PATH.read_text(encoding="utf-8"))


class ScamCueMatcher:
    """Detects frozen taxonomy scam cues via phrase lexicons, regex, and RapidFuzz."""

    def __init__(self, fuzzy_threshold: int = 86) -> None:
        self._data = load_lexicon()["cues"]
        self._fuzzy_threshold = fuzzy_threshold
        self._compiled_regex: dict[str, list[re.Pattern[str]]] = {}
        self._phrase_list: dict[str, list[str]] = {}
        self._fuzzy_list: dict[str, list[str]] = {}

        for cue_name, spec in self._data.items():
            phrases: list[str] = []
            for lang_phrases in spec.get("phrases", {}).values():
                phrases.extend(p.lower().strip() for p in lang_phrases if p.strip())
            self._phrase_list[cue_name] = phrases
            self._compiled_regex[cue_name] = [
                re.compile(pat, re.IGNORECASE | re.UNICODE) for pat in spec.get("regex", [])
            ]
            self._fuzzy_list[cue_name] = [p.lower().strip() for p in spec.get("fuzzy", []) if p.strip()]

    @staticmethod
    def _is_negated(cue_name: str, text_lower: str, match_start: int) -> bool:
        if cue_name not in _NEGATION_SENSITIVE_CUES:
            return False
        prefix = text_lower[max(0, match_start - 40) : match_start]
        # Avoid suppressing "don't tell anyone ... OTP" where negation belongs to secrecy
        if re.search(r"(?:tell|inform|share\s+with\s+anyone|batana|sangu)\s*$", prefix):
            return False
        return bool(_NEGATION_RE.search(prefix))

    @staticmethod
    def _contains_phrase(text_lower: str, phrase: str) -> int:
        """Return match start index if phrase appears with word boundaries for ASCII tokens, else -1."""
        if phrase.isascii() and len(phrase) <= 6 and " " not in phrase:
            m = re.search(rf"\b{re.escape(phrase)}\b", text_lower)
            return m.start() if m else -1
        idx = text_lower.find(phrase)
        if idx == -1:
            return -1
        # Enforce word boundary at start/end for ASCII phrases so short words don't match inside words
        if phrase.isascii():
            before_ok = idx == 0 or not text_lower[idx - 1].isalnum()
            end_idx = idx + len(phrase)
            after_ok = end_idx == len(text_lower) or not text_lower[end_idx].isalnum()
            if not (before_ok and after_ok):
                return -1
        return idx

    def detect(self, text: str) -> dict[str, float]:
        """Return `{cue_name: match_confidence}` for all matched cues in `text`."""
        if not text or not text.strip():
            return {}

        text_norm = " ".join(text.strip().split())
        text_lower = text_norm.lower()
        detected: dict[str, float] = {}

        for cue_name in self._data:
            best_conf = 0.0

            # 1. Exact / multilingual phrase matching
            for phrase in self._phrase_list[cue_name]:
                idx = self._contains_phrase(text_lower, phrase)
                if idx != -1 and not self._is_negated(cue_name, text_lower, idx):
                    best_conf = max(best_conf, 1.0)
                    break

            # 2. Regex matching
            if best_conf < 1.0:
                for pat in self._compiled_regex[cue_name]:
                    m = pat.search(text_norm)
                    if m and not self._is_negated(cue_name, text_lower, m.start()):
                        best_conf = max(best_conf, 0.95)
                        break

            # 3. RapidFuzz fuzzy matching for ASR noise & romanised spelling variations
            if best_conf < 0.90 and len(text_lower) >= 6:
                for target in self._fuzzy_list[cue_name]:
                    score = fuzz.partial_ratio(target, text_lower)
                    if score >= self._fuzzy_threshold:
                        # Check negation around approximate position via token overlap
                        if cue_name in _NEGATION_SENSITIVE_CUES and _NEGATION_RE.search(text_lower[:45]):
                            continue
                        conf = round(min(0.92, score / 100.0), 3)
                        best_conf = max(best_conf, conf)

            if best_conf > 0.0:
                detected[cue_name] = best_conf

        return detected
