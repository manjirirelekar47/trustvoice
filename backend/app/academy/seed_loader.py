"""Offline seed JSON and frozen taxonomy loaders for Academy (SG)."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

SEED_DIR = Path(__file__).resolve().parent / "seed"
REPO_ROOT = Path(__file__).resolve().parents[3]
TAXONOMY_PATH = REPO_ROOT / "contracts" / "taxonomy.json"

SUPPORTED_LANGS = ("en", "hi", "mr")


def normalize_lang(lang: str | None) -> str:
    """Normalize language code to one of en, hi, mr."""
    if not lang:
        return "en"
    short = lang.split("-")[0].strip().lower()
    return short if short in SUPPORTED_LANGS else "en"


def pick_text(value: Any, lang: str) -> Any:
    """Return localized value for `lang` with English fallback."""
    if isinstance(value, dict) and any(k in value for k in SUPPORTED_LANGS):
        return value.get(lang) or value.get("en") or next(iter(value.values()))
    return value


@lru_cache(maxsize=1)
def load_taxonomy() -> dict[str, Any]:
    """Load frozen `contracts/taxonomy.json` (read-only)."""
    return json.loads(TAXONOMY_PATH.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_quiz_seed() -> dict[str, Any]:
    """Load offline quiz question bank."""
    return json.loads((SEED_DIR / "quiz_questions.json").read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_drills_seed() -> dict[str, Any]:
    """Load offline call/SMS simulation drills."""
    return json.loads((SEED_DIR / "drills.json").read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_hub_seed() -> dict[str, Any]:
    """Load offline Awareness Hub patterns and verified portals."""
    return json.loads((SEED_DIR / "awareness_hub.json").read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_rights_seed() -> dict[str, Any]:
    """Load offline Know Your Rights (India Code) and 1930 Golden-Hour guide."""
    return json.loads((SEED_DIR / "rights_1930.json").read_text(encoding="utf-8"))
