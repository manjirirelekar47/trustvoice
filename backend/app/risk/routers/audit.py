"""Audit trail listing and SHA-256 hash-chain verification endpoints (SP)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query

from app.risk.audit_log import audit_log
from app.shared.interfaces import VerifyResult

router = APIRouter(prefix="/api/risk/audit", tags=["risk-audit"])


@router.get("/verify", response_model=VerifyResult)
async def verify_audit_chain() -> VerifyResult:
    """Verify integrity of the SQLite SHA-256 hash-chained audit trail."""
    return await audit_log.verify()


@router.get("/entries")
async def list_audit_entries(
    limit: int = Query(default=50, ge=1, le=500),
    session_id: str | None = Query(default=None),
) -> dict[str, Any]:
    """Return recent audit log entries (metadata only; never audio, transcripts, or codewords)."""
    entries = audit_log.list_entries_sync(limit=limit, session_id=session_id)
    return {"entries": entries, "count": len(entries)}
