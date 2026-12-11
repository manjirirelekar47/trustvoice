"""Core REST API endpoints (`/api/core/*`) owned by MR."""

from __future__ import annotations

import os
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import delete
from sqlmodel import Session, select

from app.core.models import CoreCodeword, CoreContact, CoreHold, CoreInvite
from app.core.security import create_invite, set_family_codeword
from app.shared.db import get_session

router = APIRouter(prefix="/api/core", tags=["core"])
SessionDep = Annotated[Session, Depends(get_session)]


class ContactCreate(BaseModel):
    """Payload to create a Trusted Circle contact."""

    name: str = Field(min_length=1, max_length=80)
    relation: str | None = Field(default=None, max_length=60)
    priority: int = Field(default=0, ge=0, le=100)
    telegram_chat_id: str | None = Field(default=None, max_length=64)
    active: bool = True


class ContactUpdate(BaseModel):
    """Payload to partially update a Trusted Circle contact."""

    name: str | None = Field(default=None, min_length=1, max_length=80)
    relation: str | None = Field(default=None, max_length=60)
    priority: int | None = Field(default=None, ge=0, le=100)
    telegram_chat_id: str | None = Field(default=None, max_length=64)
    active: bool | None = None


class ContactRead(BaseModel):
    """Public representation of a Trusted Circle contact."""

    id: str
    name: str
    relation: str | None
    priority: int
    active: bool
    telegram_linked: bool
    created_at: int


class InviteResponse(BaseModel):
    """Single-use Telegram deep-link invite response."""

    invite_code: str
    contact_id: str
    telegram_link: str
    expires_at: int


class CodewordSetRequest(BaseModel):
    """Request body for setting the family verification code word."""

    codeword: str = Field(min_length=2, max_length=128)


class CodewordStatusResponse(BaseModel):
    """Non-sensitive codeword configuration status."""

    configured: bool
    updated_at: int | None = None


def _to_contact_read(contact: CoreContact) -> ContactRead:
    return ContactRead(
        id=contact.id,
        name=contact.name,
        relation=contact.relation,
        priority=contact.priority,
        active=contact.active,
        telegram_linked=bool(contact.telegram_chat_id),
        created_at=contact.created_at,
    )


def _resolve_bot_username(request: Request) -> str:
    ptb = getattr(request.app.state, "ptb", None)
    bot = getattr(ptb, "bot", None) if ptb is not None else None
    username = getattr(bot, "username", None) if bot is not None else None
    if username:
        return str(username)
    return os.environ.get("TELEGRAM_BOT_USERNAME", "TrustVoiceBot").lstrip("@") or "TrustVoiceBot"


@router.get("/contacts", response_model=list[ContactRead])
def list_contacts(session: SessionDep) -> list[ContactRead]:
    """List Trusted Circle contacts ordered by escalation priority."""
    stmt = select(CoreContact).order_by(CoreContact.priority, CoreContact.created_at)
    contacts = session.exec(stmt).all()
    return [_to_contact_read(c) for c in contacts]


@router.post("/contacts", response_model=ContactRead, status_code=status.HTTP_201_CREATED)
def create_contact(payload: ContactCreate, session: SessionDep) -> ContactRead:
    """Create a new Trusted Circle contact."""
    contact = CoreContact(
        name=payload.name.strip(),
        relation=payload.relation.strip() if payload.relation else None,
        priority=payload.priority,
        telegram_chat_id=payload.telegram_chat_id,
        active=payload.active,
    )
    session.add(contact)
    session.commit()
    session.refresh(contact)
    return _to_contact_read(contact)


@router.patch("/contacts/{contact_id}", response_model=ContactRead)
def update_contact(contact_id: str, payload: ContactUpdate, session: SessionDep) -> ContactRead:
    """Update an existing Trusted Circle contact."""
    contact = session.get(CoreContact, contact_id)
    if contact is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contact not found")

    if payload.name is not None:
        contact.name = payload.name.strip()
    if payload.relation is not None:
        contact.relation = payload.relation.strip() or None
    if payload.priority is not None:
        contact.priority = payload.priority
    if payload.telegram_chat_id is not None:
        contact.telegram_chat_id = payload.telegram_chat_id or None
    if payload.active is not None:
        contact.active = payload.active

    session.add(contact)
    session.commit()
    session.refresh(contact)
    return _to_contact_read(contact)


@router.delete("/contacts/{contact_id}")
def delete_contact(contact_id: str, session: SessionDep) -> dict[str, bool | str]:
    """Delete a Trusted Circle contact and any pending invite codes."""
    contact = session.get(CoreContact, contact_id)
    if contact is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contact not found")

    session.exec(delete(CoreInvite).where(CoreInvite.contact_id == contact_id))
    session.delete(contact)
    session.commit()
    return {"deleted": True, "id": contact_id}


@router.post("/contacts/{contact_id}/invite", response_model=InviteResponse)
def generate_contact_invite(
    contact_id: str,
    request: Request,
    session: SessionDep,
) -> InviteResponse:
    """Generate a single-use Telegram `t.me/<bot>?start=<invite_code>` link."""
    contact = session.get(CoreContact, contact_id)
    if contact is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contact not found")

    invite = create_invite(session, contact_id=contact_id)
    bot_username = _resolve_bot_username(request)
    return InviteResponse(
        invite_code=invite.invite_code,
        contact_id=contact_id,
        telegram_link=f"https://t.me/{bot_username}?start={invite.invite_code}",
        expires_at=invite.expires_at,
    )


@router.post("/codeword", response_model=CodewordStatusResponse)
def set_codeword(payload: CodewordSetRequest, session: SessionDep) -> CodewordStatusResponse:
    """Hash and store the family verification code word without echoing plaintext."""
    try:
        record = set_family_codeword(session, payload.codeword)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    return CodewordStatusResponse(configured=True, updated_at=record.updated_at)


@router.get("/codeword/status", response_model=CodewordStatusResponse)
def get_codeword_status(session: SessionDep) -> CodewordStatusResponse:
    """Report whether a family code word is configured (never returns the word)."""
    record = session.get(CoreCodeword, "default")
    if record is None:
        return CodewordStatusResponse(configured=False, updated_at=None)
    return CodewordStatusResponse(configured=True, updated_at=record.updated_at)


@router.get("/holds", response_model=list[CoreHold])
def list_holds(session: SessionDep) -> list[CoreHold]:
    """List Safety Holds ordered newest first."""
    stmt = select(CoreHold).order_by(CoreHold.created_at.desc())  # type: ignore[attr-defined]
    return list(session.exec(stmt).all())


@router.get("/holds/{hold_id}", response_model=CoreHold)
def get_hold(hold_id: str, session: SessionDep) -> CoreHold:
    """Fetch current status for a specific Safety Hold."""
    hold = session.get(CoreHold, hold_id)
    if hold is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hold not found")
    return hold
