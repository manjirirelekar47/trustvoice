"""Offline scenario loader for Scenario Mode (SP)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[4]
SCENARIOS_DIR = REPO_ROOT / "demo" / "scenarios"


def list_scenarios() -> list[dict[str, Any]]:
    """Return metadata for all available offline scenarios in `demo/scenarios/*.json`."""
    if not SCENARIOS_DIR.is_dir():
        return []
    items: list[dict[str, Any]] = []
    for path in sorted(SCENARIOS_DIR.glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict) or "id" not in data or "turns" not in data:
            continue
        items.append(
            {
                "id": data["id"],
                "title": data.get("title", data["id"]),
                "description": data.get("description", ""),
                "category": data.get("category", "scam"),
                "turn_count": len(data.get("turns", [])),
                "has_audio": bool(data.get("audio_wav") and (REPO_ROOT / data["audio_wav"]).is_file()),
            }
        )
    return items


def load_scenario(scenario_id: str) -> dict[str, Any]:
    """Load a specific scenario definition by ID."""
    path = SCENARIOS_DIR / f"{scenario_id}.json"
    if not path.is_file():
        raise FileNotFoundError(f"Unknown scenario '{scenario_id}'")
    return json.loads(path.read_text(encoding="utf-8"))
