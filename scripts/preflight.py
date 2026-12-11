"""Hour-0 and pre-demo preflight verification checks (MR)."""

from __future__ import annotations

import importlib
import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def main() -> int:
    print(f"Python: {sys.version.split()[0]}")
    taxonomy_path = REPO_ROOT / "contracts" / "taxonomy.json"
    taxonomy = json.loads(taxonomy_path.read_text(encoding="utf-8"))
    print(f"Taxonomy OK: {len(taxonomy['cues'])} cues, {len(taxonomy['scripts'])} scripts")

    required_modules = [
        "fastapi",
        "uvicorn",
        "pydantic",
        "pydantic_settings",
        "sqlmodel",
        "langgraph",
    ]
    missing: list[str] = []
    for mod in required_modules:
        try:
            importlib.import_module(mod)
        except ImportError:
            missing.append(mod)

    if missing:
        print(f"Missing Python packages: {', '.join(missing)}")
        return 1

    from app.main import app  # noqa: F401
    from app.shared.config import settings

    print(
        "Flags:",
        f"TV_RISK_ENGINE={settings.TV_RISK_ENGINE}",
        f"TV_TRANSPORT={settings.TV_TRANSPORT}",
        f"TV_MODE={settings.TV_MODE}",
        f"TV_DEMO={settings.TV_DEMO}",
    )
    print("Preflight PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
