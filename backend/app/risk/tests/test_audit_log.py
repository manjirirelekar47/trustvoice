"""Tests for SHA-256 hash-chained SQLiteAuditLog and privacy sanitization (SP)."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest
from sqlalchemy import create_engine

from app.risk.audit_log import SQLiteAuditLog
from app.shared.interfaces import AuditLog


@pytest.mark.asyncio
async def test_audit_log_chain_and_privacy(tmp_path: Path) -> None:
    db_path = tmp_path / "test_audit.db"
    eng = create_engine(f"sqlite:///{db_path.as_posix()}", connect_args={"check_same_thread": False})
    try:
        log = SQLiteAuditLog(db_engine=eng, bus=None)
        assert isinstance(log, AuditLog)

        empty_res = await log.verify()
        assert empty_res.valid is True
        assert empty_res.total_rows == 0

        await log.append(
            "s1",
            "risk.level_changed",
            {
                "level": "high",
                "score": 0.72,
                "transcript": "SECRET TRANSCRIPT MUST BE STRIPPED",
                "raw_audio": b"\x00\x01\x02",
                "pcm16": "should_not_exist",
                "codeword": "mango-42",
                "answer_text": "mango-42",
            },
        )
        await log.append("s1", "risk.turn_evaluated", {"level": "critical", "score": 0.88})
        await log.append("s1", "session.ended", {"final_level": "critical", "final_score": 0.88})

        res = await log.verify()
        assert res.valid is True
        assert res.total_rows == 3
        assert res.first_broken_seq is None

        entries = log.list_entries_sync(limit=10)
        assert len(entries) == 3
        serialized_all = str(entries)
        for forbidden in ("SECRET TRANSCRIPT", "mango-42", "should_not_exist"):
            assert forbidden not in serialized_all

        # Tamper row seq=2 directly in SQLite
        conn = sqlite3.connect(str(db_path))
        conn.execute(
            "UPDATE risk_audit_entries SET payload_json = ? WHERE seq = 2",
            ('{"level":"low","score":0.05}',),
        )
        conn.commit()
        conn.close()

        tampered = await log.verify()
        assert tampered.valid is False
        assert tampered.total_rows == 3
        assert tampered.first_broken_seq == 2
        assert tampered.reason is not None
    finally:
        eng.dispose()
