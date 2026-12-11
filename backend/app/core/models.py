"""Core SQLModel tables (`core_*`) owned by MR (`feat/core`)."""

from __future__ import annotations

import time
import uuid

from sqlmodel import Field, SQLModel


def _now_ts() -> int:
    return int(time.time())


def _new_id() -> str:
    return uuid.uuid4().hex


class CoreContact(SQLModel, table=True):
    """Trusted Circle emergency contact."""

    __tablename__ = "core_contacts"

    id: str = Field(default_factory=_new_id, primary_key=True)
    name: str
    relation: str | None = None
    telegram_chat_id: str | None = Field(default=None, index=True)
    priority: int = Field(default=0, index=True)
    active: bool = Field(default=True)
    created_at: int = Field(default_factory=_now_ts)


class CoreInvite(SQLModel, table=True):
    """Single-use Telegram deep-link invite bound to a Trusted Circle contact."""

    __tablename__ = "core_invites"

    invite_code: str = Field(primary_key=True)
    contact_id: str = Field(foreign_key="core_contacts.id", index=True)
    used: int = Field(default=0)
    expires_at: int
    created_at: int = Field(default_factory=_now_ts)


class CoreCodeword(SQLModel, table=True):
    """Salted scrypt hash of the family verification code word (never plaintext)."""

    __tablename__ = "core_codewords"

    id: str = Field(default="default", primary_key=True)
    salt_hex: str
    hash_hex: str
    updated_at: int = Field(default_factory=_now_ts)


class CoreCallback(SQLModel, table=True):
    """Single-use Telegram inline-button callback token (`cb:<token>`)."""

    __tablename__ = "core_callbacks"

    token: str = Field(primary_key=True)
    hold_id: str = Field(index=True)
    contact_id: str = Field(index=True)
    action: str
    used: int = Field(default=0)
    expires_at: int
    created_at: int = Field(default_factory=_now_ts)


class CoreHold(SQLModel, table=True):
    """Persisted Safety Hold state and outcome."""

    __tablename__ = "core_holds"

    hold_id: str = Field(primary_key=True)
    session_id: str = Field(index=True)
    risk_level: str
    status: str = Field(default="codeword")
    codeword_result: str = Field(default="pending")
    contact_current: str | None = None
    escalation_idx: int = Field(default=0)
    deadline_ts: int | None = None
    outcome: str | None = None
    closed: bool = Field(default=False)
    created_at: int = Field(default_factory=_now_ts)
    updated_at: int = Field(default_factory=_now_ts)
