"""Loader for frozen contracts/taxonomy.json (SP)."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[3]
TAXONOMY_PATH = REPO_ROOT / "contracts" / "taxonomy.json"


@lru_cache(maxsize=1)
def load_taxonomy() -> dict[str, Any]:
    """Load and cache the frozen taxonomy contract."""
    return json.loads(TAXONOMY_PATH.read_text(encoding="utf-8"))
