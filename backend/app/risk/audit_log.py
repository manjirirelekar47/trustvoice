"""SHA-256 hash-chained AuditLog implementation (SP)."""

from __future__ import annotations

import asyncio
import hashlib
import json
import time
from typing import Any

from sqlalchemy.engine import Engine
from sqlmodel import Session, SQLModel, select

from app.risk.models import RiskAuditEntry
from app.shared.db import engine as default_engine
from app.shared.event_bus import EventBus, event_bus
from app.shared.interfaces import AuditEntryEvent, VerifyResult

GENESIS_HASH = "0" * 64

_FORBIDDEN_KEYS = {
    "raw_audio",
    "audio_bytes",
    "pcm",
    "pcm16",
    "wav_bytes",
    "transcript",
    "transcript_text",
    "partial_text",
    "utterance",
    "text",
    "codeword",
    "plain_codeword",
    "answer_text",
    "secret",
}


def sanitize_payload(payload: dict[str, Any]) -> dict[str, Any]:
    """Strip any forbidden raw audio, transcript, or codeword fields recursively."""

    def _clean(obj: Any) -> Any:
        if isinstance(obj, (bytes, bytearray, memoryview)):
            return "<redacted_bytes>"
        if isinstance(obj, dict):
            cleaned: dict[str, Any] = {}
            for key, val in obj.items():
                key_lower = str(key).lower()
                if key_lower in _FORBIDDEN_KEYS:
                    continue
                if key_lower == "audio" and isinstance(val, (bytes, bytearray, str)):
                    continue
                cleaned[str(key)] = _clean(val)
            return cleaned
        if isinstance(obj, list):
            return [_clean(item) for item in obj]
        return obj

    result = _clean(payload)
    return result if isinstance(result, dict) else {}


def canonical_payload_json(payload: dict[str, Any]) -> str:
    """Serialize sanitized payload deterministically for hashing."""
    sanitized = sanitize_payload(payload)
    return json.dumps(sanitized, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def compute_row_hash(
    seq: int,
    session_id: str,
    ts_ms: int,
    event: str,
    payload_json: str,
    prev_hash: str,
) -> str:
    """Compute SHA-256 chain hash over immutable audit fields."""
    raw = f"{seq}|{session_id}|{ts_ms}|{event}|{payload_json}|{prev_hash}".encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


class SQLiteAuditLog:
    """SQLite-backed SHA-256 hash-chained audit log satisfying `AuditLog` protocol."""

    def __init__(
        self,
        db_engine: Engine | None = None,
        bus: EventBus | None = event_bus,
    ) -> None:
        self._engine: Engine = db_engine or default_engine
        self._bus = bus
        self._lock = asyncio.Lock()
        self._initialized = False

    def ensure_tables(self) -> None:
        """Create `risk_audit_entries` table if missing."""
        if not self._initialized:
            SQLModel.metadata.create_all(self._engine, tables=[RiskAuditEntry.__table__])
            self._initialized = True

    def append_sync(self, session_id: str, event: str, payload: dict[str, Any]) -> RiskAuditEntry:
        """Synchronously append a hash-chained row inside a single DB transaction."""
        self.ensure_tables()
        ts_ms = int(time.time() * 1000)
        payload_json = canonical_payload_json(payload)

        with Session(self._engine) as db:
            last = db.exec(
                select(RiskAuditEntry).order_by(RiskAuditEntry.seq.desc()).limit(1)  # type: ignore[union-attr]
            ).first()
            next_seq = 1 if last is None or last.seq is None else last.seq + 1
            prev_hash = GENESIS_HASH if last is None else last.row_hash
            row_hash = compute_row_hash(
                seq=next_seq,
                session_id=session_id,
                ts_ms=ts_ms,
                event=event,
                payload_json=payload_json,
                prev_hash=prev_hash,
            )
            entry = RiskAuditEntry(
                seq=next_seq,
                session_id=session_id,
                ts_ms=ts_ms,
                event=event,
                payload_json=payload_json,
                prev_hash=prev_hash,
                row_hash=row_hash,
            )
            db.add(entry)
            db.commit()
            db.refresh(entry)
            return entry

    async def append(self, session_id: str, event: str, payload: dict[str, Any]) -> None:
        """Append an audit event safely and broadcast `AuditEntryEvent` on EventBus."""
        async with self._lock:
            entry = await asyncio.to_thread(self.append_sync, session_id, event, payload)
        if self._bus is not None and entry.seq is not None:
            await self._bus.publish(
                session_id,
                AuditEntryEvent(
                    seq=entry.seq,
                    event=entry.event,
                    hash_prefix=entry.row_hash[:8],
                ),
            )

    def verify_sync(self) -> VerifyResult:
        """Verify full SHA-256 hash chain integrity from seq=1 onwards."""
        self.ensure_tables()
        with Session(self._engine) as db:
            rows = list(
                db.exec(
                    select(RiskAuditEntry).order_by(RiskAuditEntry.seq.asc())  # type: ignore[union-attr]
                ).all()
            )

        total = len(rows)
        if total == 0:
            return VerifyResult(valid=True, total_rows=0, first_broken_seq=None, reason=None)

        expected_seq = 1
        expected_prev = GENESIS_HASH
        for row in rows:
            if row.seq != expected_seq:
                return VerifyResult(
                    valid=False,
                    total_rows=total,
                    first_broken_seq=expected_seq,
                    reason=f"Sequence gap or mismatch: expected seq {expected_seq}, found {row.seq}",
                )
            if row.prev_hash != expected_prev:
                return VerifyResult(
                    valid=False,
                    total_rows=total,
                    first_broken_seq=row.seq,
                    reason=f"Previous hash mismatch at seq {row.seq}",
                )
            recomputed = compute_row_hash(
                seq=row.seq,
                session_id=row.session_id,
                ts_ms=row.ts_ms,
                event=row.event,
                payload_json=row.payload_json,
                prev_hash=row.prev_hash,
            )
            if recomputed != row.row_hash:
                return VerifyResult(
                    valid=False,
                    total_rows=total,
                    first_broken_seq=row.seq,
                    reason=f"SHA-256 hash mismatch at seq {row.seq} (row payload or fields modified)",
                )
            expected_seq += 1
            expected_prev = row.row_hash

        return VerifyResult(valid=True, total_rows=total, first_broken_seq=None, reason=None)

    async def verify(self) -> VerifyResult:
        """Asynchronously verify the SHA-256 audit hash chain."""
        async with self._lock:
            return await asyncio.to_thread(self.verify_sync)

    def list_entries_sync(self, limit: int = 100, session_id: str | None = None) -> list[dict[str, Any]]:
        """Return recent audit entries (newest first) for UI and inspection."""
        self.ensure_tables()
        with Session(self._engine) as db:
            stmt = select(RiskAuditEntry)
            if session_id:
                stmt = stmt.where(RiskAuditEntry.session_id == session_id)
            stmt = stmt.order_by(RiskAuditEntry.seq.desc()).limit(limit)  # type: ignore[union-attr]
            rows = list(db.exec(stmt).all())

        out: list[dict[str, Any]] = []
        for row in rows:
            try:
                payload = json.loads(row.payload_json)
            except json.JSONDecodeError:
                payload = {}
            out.append(
                {
                    "seq": row.seq,
                    "session_id": row.session_id,
                    "ts_ms": row.ts_ms,
                    "event": row.event,
                    "payload": payload,
                    "prev_hash": row.prev_hash,
                    "row_hash": row.row_hash,
                    "hash_prefix": row.row_hash[:8],
                }
            )
        return out


audit_log = SQLiteAuditLog()
