"""Audit log SHA-256 tamper demonstration script (SP).

Usage:
    python scripts/tamper_demo.py
    python scripts/tamper_demo.py --seq 2 --auto-restore
    python scripts/tamper_demo.py --db backend/trustvoice.db --seq 1
"""

from __future__ import annotations

import argparse
import sqlite3
import sys
from pathlib import Path

from sqlalchemy import create_engine

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.risk.audit_log import SQLiteAuditLog  # noqa: E402


def _default_db_path() -> Path:
    candidates = [
        BACKEND_DIR / "trustvoice.db",
        REPO_ROOT / "trustvoice.db",
    ]
    for path in candidates:
        if path.is_file():
            return path
    return candidates[0]


def main() -> int:
    parser = argparse.ArgumentParser(description="Demonstrate SHA-256 audit chain tamper detection.")
    parser.add_argument("--db", help="Path to SQLite database file (defaults to trustvoice.db)")
    parser.add_argument("--seq", type=int, help="Specific row seq to tamper (defaults to last row)")
    parser.add_argument(
        "--auto-restore",
        action="store_true",
        help="Restore original payload after demonstrating tamper detection",
    )
    args = parser.parse_args()

    db_path = Path(args.db) if args.db else _default_db_path()
    engine = create_engine(f"sqlite:///{db_path.as_posix()}", connect_args={"check_same_thread": False})
    audit = SQLiteAuditLog(db_engine=engine, bus=None)
    audit.ensure_tables()

    # Seed sample entries if database has fewer than 3 rows so demo always works
    before = audit.verify_sync()
    if before.total_rows < 3:
        print(f"Seeding 3 sample audit entries into {db_path}...")
        audit.append_sync("tamper-demo", "session.started", {"level": "low", "score": 0.10})
        audit.append_sync("tamper-demo", "risk.level_changed", {"level": "caution", "score": 0.42})
        audit.append_sync("tamper-demo", "risk.level_changed", {"level": "high", "score": 0.72})
        before = audit.verify_sync()

    print(f"[1] Verify before tamper: valid={before.valid}, total_rows={before.total_rows}")
    if not before.valid:
        print(f"    Chain already broken at seq={before.first_broken_seq}: {before.reason}")
        return 1

    target_seq = args.seq if args.seq is not None else max(1, before.total_rows - 1)
    conn = sqlite3.connect(str(db_path))
    try:
        cur = conn.cursor()
        row = cur.execute(
            "SELECT payload_json FROM risk_audit_entries WHERE seq = ?",
            (target_seq,),
        ).fetchone()
        if row is None:
            print(f"Error: seq={target_seq} not found in risk_audit_entries.", file=sys.stderr)
            return 2

        original_payload = row[0]
        tampered_payload = '{"level":"low","score":0.01,"tampered":true}'
        print(f"[2] Tampering SQLite row seq={target_seq} payload directly...")
        cur.execute(
            "UPDATE risk_audit_entries SET payload_json = ? WHERE seq = ?",
            (tampered_payload, target_seq),
        )
        conn.commit()

        after = audit.verify_sync()
        print(
            f"[3] Verify after tamper: valid={after.valid}, total_rows={after.total_rows}, "
            f"first_broken_seq={after.first_broken_seq}, reason={after.reason}"
        )

        if args.auto_restore:
            cur.execute(
                "UPDATE risk_audit_entries SET payload_json = ? WHERE seq = ?",
                (original_payload, target_seq),
            )
            conn.commit()
            restored = audit.verify_sync()
            print(f"[4] Restored row seq={target_seq}; verify valid={restored.valid}")
    finally:
        conn.close()
        engine.dispose()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
