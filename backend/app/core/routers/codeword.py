"""Core family code word endpoints (`/api/core/codeword*`)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlmodel import Session, select

from app.core.codeword import hash_codeword, normalize_codeword, verify_codeword_hash
from app.core.models import CoreCodewordConfig
from app.shared.db import get_session

router = APIRouter(prefix="/api/core/codeword", tags=["core"])


class CodewordSetRequest(BaseModel):
    codeword: str


class CodewordStatusResponse(BaseModel):
    configured: bool
    updated_at: str | None = None


class CodewordVerifyRequest(BaseModel):
    answer_text: str | None = None
    refused: bool = False


class CodewordVerifyResponse(BaseModel):
    result: Literal["match", "mismatch", "refused", "not_configured"]
    configured: bool


@router.get("/status", response_model=CodewordStatusResponse)
async def get_codeword_status(
    session: Session = Depends(get_session),
) -> CodewordStatusResponse:
    """Return whether a family code word is configured (never returns the word or hash)."""
    row = session.exec(select(CoreCodewordConfig).limit(1)).first()
    if row is None:
        return CodewordStatusResponse(configured=False, updated_at=None)
    return CodewordStatusResponse(configured=True, updated_at=row.updated_at.isoformat())


@router.post("", response_model=CodewordStatusResponse)
async def set_codeword(
    payload: CodewordSetRequest,
    session: Session = Depends(get_session),
) -> CodewordStatusResponse:
    """Store a salted scrypt hash of the family code word (never echoes the word)."""
    normalized = normalize_codeword(payload.codeword)
    if len(normalized) < 3:
        raise HTTPException(
            status_code=400,
            detail="Code word must be at least 3 characters.",
        )

    salt_hex, hash_hex = hash_codeword(normalized)
    now = datetime.now(timezone.utc)
    row = session.exec(select(CoreCodewordConfig).limit(1)).first()
    if row is None:
        row = CoreCodewordConfig(
            salt_hex=salt_hex,
            scrypt_hash_hex=hash_hex,
            updated_at=now,
        )
        session.add(row)
    else:
        row.salt_hex = salt_hex
        row.scrypt_hash_hex = hash_hex
        row.updated_at = now
        session.add(row)

    session.commit()
    session.refresh(row)
    return CodewordStatusResponse(configured=True, updated_at=row.updated_at.isoformat())


@router.post("/verify", response_model=CodewordVerifyResponse)
async def verify_codeword_attempt(
    payload: CodewordVerifyRequest,
    session: Session = Depends(get_session),
) -> CodewordVerifyResponse:
    """Verify a caller's code word attempt using constant-time scrypt comparison."""
    row = session.exec(select(CoreCodewordConfig).limit(1)).first()
    configured = row is not None

    if payload.refused:
        return CodewordVerifyResponse(result="refused", configured=configured)

    attempt = (payload.answer_text or "").strip()
    if not attempt:
        raise HTTPException(
            status_code=400,
            detail="Enter what the caller answered or mark as refused.",
        )

    if row is None:
        return CodewordVerifyResponse(result="not_configured", configured=False)

    matched = verify_codeword_hash(attempt, row.salt_hex, row.scrypt_hash_hex)
    return CodewordVerifyResponse(
        result="match" if matched else "mismatch",
        configured=True,
    )
