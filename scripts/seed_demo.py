"""Seed SQLite database for TrustVoice demo (MR)."""

from __future__ import annotations

import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def main() -> int:
    from app.shared.db import init_db

    init_db()
    print("Database initialized (SQLite WAL). Hour-0 demo seed stub complete.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
