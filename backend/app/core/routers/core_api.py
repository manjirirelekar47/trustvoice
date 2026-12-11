"""Core REST API endpoints (`/api/core/*`) with SMS Trusted Circle registration."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import delete
from sqlmodel import Session, select

from app.core.models import CoreCodeword, CoreContact, CoreHold, CoreInvite
from app.core.security import (
    create_invite,
    mask_phone_number,
    normalize_phone_number,
    set_family_codeword,
)
from app.core.transports.sms_transport import SMSTransport
from app.shared.config import settings
from app.shared.db import get_session

router = APIRouter(prefix="/api/core", tags=["core"])
SessionDep = Annotated[Session, Depends(get_session)]


class ContactCreate(BaseModel):
    """Payload to create a Trusted Circle contact with a mobile number for SMS."""

    name: str = Field(min_length=1, max_length=80)
    relation: str | None = Field(default=None, max_length=60)
    phone_number: str = Field(min_length=8, max_length=24)
    priority: int = Field(default=0, ge=0, le=100)
    active: bool = True


class ContactUpdate(BaseModel):
    """Payload to partially update a Trusted Circle contact."""

    name: str | None = Field(default=None, min_length=1, max_length=80)
    relation: str | None = Field(default=None, max_length=60)
    phone_number: str | None = Field(default=None, max_length=24)
    priority: int | None = Field(default=None, ge=0, le=100)
    active: bool | None = None


class ContactRead(BaseModel):
    """Public representation of a Trusted Circle contact."""

    id: str
    name: str
    relation: str | None
    phone_number: str | None
    phone_masked: str | None
    priority: int
    active: bool
    sms_ready: bool
    created_at: int


class InviteResponse(BaseModel):
    """Single-use SMS verification enrollment code response."""

    invite_code: str
    contact_id: str
    expires_at: int


class SmsStatusResponse(BaseModel):
    """Non-sensitive SMS transport configuration status."""

    transport_mode: str
    provider: str
    configured: bool
    demo_mode: bool


class CodewordSetRequest(BaseModel):
    """Request body for setting the family verification code word."""

    codeword: str = Field(min_length=2, max_length=128)


class CodewordStatusResponse(BaseModel):
    """Non-sensitive codeword configuration status."""

    configured: bool
    updated_at: int | None = None


def _to_contact_read(contact: CoreContact) -> ContactRead:
    phone = contact.phone_number
    return ContactRead(
        id=contact.id,
        name=contact.name,
        relation=contact.relation,
        phone_number=phone,
        phone_masked=mask_phone_number(phone),
        priority=contact.priority,
        active=contact.active,
        sms_ready=bool(phone),
        created_at=contact.created_at,
    )


@router.get("/sms/status", response_model=SmsStatusResponse)
def get_sms_status() -> SmsStatusResponse:
    """Report active SMS provider and whether env credentials are present (never returns secrets)."""
    sms = SMSTransport()
    return SmsStatusResponse(
        transport_mode=settings.TV_TRANSPORT,
        provider=sms.provider,
        configured=sms.is_configured(),
        demo_mode=settings.TV_DEMO,
    )


@router.get("/contacts", response_model=list[ContactRead])
def list_contacts(session: SessionDep) -> list[ContactRead]:
    """List Trusted Circle contacts ordered by escalation priority."""
    stmt = select(CoreContact).order_by(CoreContact.priority, CoreContact.created_at)
    contacts = session.exec(stmt).all()
    return [_to_contact_read(c) for c in contacts]


@router.post("/contacts", response_model=ContactRead, status_code=status.HTTP_201_CREATED)
def create_contact(payload: ContactCreate, session: SessionDep) -> ContactRead:
    """Create a new Trusted Circle contact with a validated mobile number."""
    normalized = normalize_phone_number(payload.phone_number)
    if normalized is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid mobile number. Use E.164 (e.g. +919876543210) or a 10-digit Indian mobile number.",
        )

    contact = CoreContact(
        name=payload.name.strip(),
        relation=payload.relation.strip() if payload.relation else None,
        phone_number=normalized,
        priority=payload.priority,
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
    if payload.phone_number is not None:
        if payload.phone_number.strip() == "":
            contact.phone_number = None
        else:
            normalized = normalize_phone_number(payload.phone_number)
            if normalized is None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Invalid mobile number.",
                )
            contact.phone_number = normalized
    if payload.priority is not None:
        contact.priority = payload.priority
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
    session: SessionDep,
) -> InviteResponse:
    """Generate a single-use enrollment invite code for `contact_id`."""
    contact = session.get(CoreContact, contact_id)
    if contact is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contact not found")

    invite = create_invite(session, contact_id=contact_id)
    return InviteResponse(
        invite_code=invite.invite_code,
        contact_id=contact_id,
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
