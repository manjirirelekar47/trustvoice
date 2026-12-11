"""Risk SQLModel tables (`risk_*`) owned by SP."""

from __future__ import annotations

from sqlmodel import Field, SQLModel


class RiskAuditEntry(SQLModel, table=True):
    """SHA-256 hash-chained audit trail row (never stores audio, transcripts, or codewords)."""

    __tablename__ = "risk_audit_entries"

    seq: int | None = Field(default=None, primary_key=True)
    session_id: str = Field(index=True)
    ts_ms: int
    event: str = Field(index=True)
    payload_json: str
    prev_hash: str
    row_hash: str = Field(index=True)
