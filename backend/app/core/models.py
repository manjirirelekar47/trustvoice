"""Core SQLModel tables (`core_*`)."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlmodel import Field, SQLModel


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


class CoreCodewordConfig(SQLModel, table=True):
    """Salted scrypt hash of the family secret code word (never stored in plain text)."""

    __tablename__ = "core_codeword_config"

    id: int | None = Field(default=None, primary_key=True)
    salt_hex: str = Field(max_length=64)
    scrypt_hash_hex: str = Field(max_length=128)
    updated_at: datetime = Field(default_factory=_utc_now)
