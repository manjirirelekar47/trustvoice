"""Demo-only `/api/core/family/*` simulator router using single-use callback tokens."""

from __future__ import annotations

import time
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import update
from sqlmodel import Session, select

from app.core.models import CoreCallback, CoreContact, CoreHold
from app.core.security import consume_callback_token, format_callback_data
from app.core.transports.registry import get_active_hold_manager
from app.core.transports.sms_transport import PROMPT_TEXT, resolve_contact_idx
from app.shared.config import settings
from app.shared.db import get_session

router = APIRouter(prefix="/api/core/family", tags=["core-family"])
SessionDep = Annotated[Session, Depends(get_session)]


def _require_demo_mode() -> None:
    if not settings.TV_DEMO:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Family Simulator is strictly available in demo mode (TV_DEMO=1).",
        )


class FamilyPendingPrompt(BaseModel):
    """Pending Trusted Circle verification prompt rendered in `/family` demo simulator."""

    hold_id: str
    contact_id: str
    contact_name: str
    text: str
    yes_token: str | None = None
    no_token: str | None = None
    expires_at: int


class FamilyReplyRequest(BaseModel):
    """Reply payload containing the single-use `cb:<token>` callback string."""

    token: str = Field(min_length=1, max_length=64)


class FamilyReplyResponse(BaseModel):
    """Result of submitting a `/family` Trusted Circle reply."""

    accepted: bool
    hold_id: str
    contact_id: str
    action: Literal["yes", "no"]


@router.get("/pending", response_model=list[FamilyPendingPrompt])
def list_pending_prompts(session: SessionDep) -> list[FamilyPendingPrompt]:
    """List active unconsumed Trusted Circle simulator prompts (demo mode only)."""
    _require_demo_mode()
    now = int(time.time())
    callbacks = session.exec(
        select(CoreCallback)
        .where(
            CoreCallback.used == 0,
            CoreCallback.expires_at > now,
            CoreCallback.action.in_(["yes", "no"]),  # type: ignore[attr-defined]
        )
        .order_by(CoreCallback.created_at)
    ).all()

    grouped: dict[tuple[str, str], dict[str, object]] = {}
    for cb in callbacks:
        hold = session.get(CoreHold, cb.hold_id)
        if hold is not None and hold.closed:
            continue
        key = (cb.hold_id, cb.contact_id)
        entry = grouped.get(key)
        if entry is None:
            contact = session.get(CoreContact, cb.contact_id)
            entry = {
                "hold_id": cb.hold_id,
                "contact_id": cb.contact_id,
                "contact_name": contact.name if contact is not None else cb.contact_id,
                "text": PROMPT_TEXT,
                "yes_token": None,
                "no_token": None,
                "expires_at": cb.expires_at,
            }
            grouped[key] = entry
        if cb.action == "yes":
            entry["yes_token"] = format_callback_data(cb.token)
        elif cb.action == "no":
            entry["no_token"] = format_callback_data(cb.token)

    return [FamilyPendingPrompt(**item) for item in grouped.values()]  # type: ignore[arg-type]


@router.post("/reply", response_model=FamilyReplyResponse)
async def submit_family_reply(
    payload: FamilyReplyRequest,
    session: SessionDep,
) -> FamilyReplyResponse:
    """Atomically consume a single-use `cb:<token>` and forward to HoldManager (demo mode only)."""
    _require_demo_mode()
    consumed = consume_callback_token(session, payload.token)
    if consumed is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Callback token expired, already used, or hold is closed",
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

    if consumed.action not in {"yes", "no"}:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid callback action",
        )

    action: Literal["yes", "no"] = "yes" if consumed.action == "yes" else "no"
    manager = get_active_hold_manager()
    accepted = False
    if manager is not None:
        expected_idx = resolve_contact_idx(manager, consumed.hold_id, consumed.contact_id)
        accepted = await manager.submit_circle_reply(
            consumed.hold_id,
            reply=action,
            expected_idx=expected_idx,
            token_valid=True,
            contact_id=consumed.contact_id,
        )

    return FamilyReplyResponse(
        accepted=accepted,
        hold_id=consumed.hold_id,
        contact_id=consumed.contact_id,
        action=action,
    )
