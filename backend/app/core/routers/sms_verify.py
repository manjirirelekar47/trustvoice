"""SMS single-use verification link endpoints (`/api/core/circle-verify/*`)."""

from __future__ import annotations

import time
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import update
from sqlmodel import Session

from app.core.models import CoreCallback, CoreContact, CoreHold
from app.core.security import consume_callback_token
from app.core.transports.registry import get_active_hold_manager
from app.core.transports.sms_transport import PROMPT_TEXT, resolve_contact_idx
from app.shared.db import get_session

router = APIRouter(prefix="/api/core/circle-verify", tags=["core-sms-verify"])
SessionDep = Annotated[Session, Depends(get_session)]


class SmsVerifyStatus(BaseModel):
    """Non-consuming metadata check for an SMS verification link."""

    valid: bool
    state: Literal["valid", "not_found", "used", "expired", "hold_closed", "superseded"]
    hold_id: str | None = None
    contact_id: str | None = None
    contact_name: str | None = None
    relation: str | None = None
    risk_level: str | None = None
    prompt_text: str = PROMPT_TEXT
    expires_at: int | None = None


class SmsVerifyRespondRequest(BaseModel):
    """Explicit confirmation payload from the trusted contact mobile page."""

    action: Literal["yes", "no"]
    confirmed: bool = False


class SmsVerifyRespondResponse(BaseModel):
    """Outcome after consuming the single-use SMS verification link."""

    accepted: bool
    action: Literal["yes", "no"]
    hold_id: str
    contact_id: str
    contact_name: str
    hold_status: str


@router.get("/{token}", response_model=SmsVerifyStatus)
def get_sms_verify_status(token: str, session: SessionDep) -> SmsVerifyStatus:
    """Inspect an SMS verification link without consuming it (safe against link-preview bots)."""
    row = session.get(CoreCallback, token.strip())
    if row is None or row.action != "link":
        return SmsVerifyStatus(valid=False, state="not_found")

    contact = session.get(CoreContact, row.contact_id)
    hold = session.get(CoreHold, row.hold_id)
    contact_name = contact.name if contact is not None else row.contact_id
    relation = contact.relation if contact is not None else None
    risk_level = hold.risk_level if hold is not None else None

    now = int(time.time())
    if row.used != 0:
        return SmsVerifyStatus(
            valid=False,
            state="used",
            hold_id=row.hold_id,
            contact_id=row.contact_id,
            contact_name=contact_name,
            relation=relation,
            risk_level=risk_level,
            expires_at=row.expires_at,
        )
    if row.expires_at <= now:
        return SmsVerifyStatus(
            valid=False,
            state="expired",
            hold_id=row.hold_id,
            contact_id=row.contact_id,
            contact_name=contact_name,
            relation=relation,
            risk_level=risk_level,
            expires_at=row.expires_at,
        )
    if hold is not None and hold.closed:
        return SmsVerifyStatus(
            valid=False,
            state="hold_closed",
            hold_id=row.hold_id,
            contact_id=row.contact_id,
            contact_name=contact_name,
            relation=relation,
            risk_level=risk_level,
            expires_at=row.expires_at,
        )

    manager = get_active_hold_manager()
    if manager is not None:
        expected_idx = resolve_contact_idx(manager, row.hold_id, row.contact_id)
        awaiting_idx = getattr(manager, "_awaiting_idx", {}).get(row.hold_id)
        if expected_idx is None or awaiting_idx is None or awaiting_idx != expected_idx:
            return SmsVerifyStatus(
                valid=False,
                state="superseded",
                hold_id=row.hold_id,
                contact_id=row.contact_id,
                contact_name=contact_name,
                relation=relation,
                risk_level=risk_level,
                expires_at=row.expires_at,
            )

    return SmsVerifyStatus(
        valid=True,
        state="valid",
        hold_id=row.hold_id,
        contact_id=row.contact_id,
        contact_name=contact_name,
        relation=relation,
        risk_level=risk_level,
        expires_at=row.expires_at,
    )


@router.post("/{token}/respond", response_model=SmsVerifyRespondResponse)
async def respond_to_sms_verify(
    token: str,
    payload: SmsVerifyRespondRequest,
    session: SessionDep,
) -> SmsVerifyRespondResponse:
    """Require explicit confirmation, atomically consume single-use token, and update Safety Hold."""
    if not payload.confirmed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit confirmation is required before submitting verification.",
        )

    row = session.get(CoreCallback, token.strip())
    if row is None or row.action != "link":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Verification link not found.")

    manager = get_active_hold_manager()
    if manager is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="No active Safety Hold manager is running.",
        )

    expected_idx = resolve_contact_idx(manager, row.hold_id, row.contact_id)
    awaiting_idx = getattr(manager, "_awaiting_idx", {}).get(row.hold_id)
    if expected_idx is None or awaiting_idx != expected_idx:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This verification link is no longer active for the current contact.",
        )

    consumed = consume_callback_token(session, token)
    if consumed is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Verification link is expired, already used, or the Safety Hold is closed.",
        )

    session.exec(
        update(CoreCallback)
        .where(
            CoreCallback.hold_id == consumed.hold_id,
            CoreCallback.contact_id == consumed.contact_id,
            CoreCallback.used == 0,
        )
        .values(used=1)
    )
    session.commit()

    accepted = await manager.submit_circle_reply(
        consumed.hold_id,
        reply=payload.action,
        expected_idx=expected_idx,
        token_valid=True,
        contact_id=consumed.contact_id,
    )
    if not accepted:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Hold already updated, escalated, or timed out.",
        )

    contact = session.get(CoreContact, consumed.contact_id)
    hold = session.get(CoreHold, consumed.hold_id)
    return SmsVerifyRespondResponse(
        accepted=True,
        action=payload.action,
        hold_id=consumed.hold_id,
        contact_id=consumed.contact_id,
        contact_name=contact.name if contact is not None else consumed.contact_id,
        hold_status=hold.status if hold is not None else ("released" if payload.action == "yes" else "cooling_off"),
    )
