"""Codeword scrypt verification and single-use callback/invite token security (MR)."""

from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import time
from typing import Literal

from sqlalchemy import text
from sqlmodel import Session

from app.core.models import CoreCallback, CoreCodeword, CoreContact, CoreInvite
from app.shared.interfaces import CodewordResult

_SCRYPT_N = 2**14
_SCRYPT_R = 8
_SCRYPT_P = 1
_SCRYPT_DKLEN = 32
_CALLBACK_PREFIX = "cb:"
_E164_RE = re.compile(r"^\+[1-9]\d{7,14}$")
_IN_10_RE = re.compile(r"^[6-9]\d{9}$")
_IN_12_RE = re.compile(r"^91[6-9]\d{9}$")


def normalize_phone_number(raw: str | None) -> str | None:
    """Normalize a mobile number to E.164 (defaults 10-digit Indian mobiles to +91); None if invalid."""
    if not raw:
        return None
    cleaned = re.sub(r"[\s\-().]+", "", raw.strip())
    if not cleaned:
        return None
    if cleaned.startswith("00"):
        cleaned = "+" + cleaned[2:]
    if _E164_RE.match(cleaned):
        return cleaned
    digits = cleaned.lstrip("+")
    if not digits.isdigit():
        return None
    if _IN_10_RE.match(digits):
        return f"+91{digits}"
    if _IN_12_RE.match(digits):
        return f"+{digits}"
    if 8 <= len(digits) <= 15 and cleaned.startswith("+"):
        return f"+{digits}"
    return None


def mask_phone_number(phone: str | None) -> str | None:
    """Mask middle digits of a phone number for safe UI/log display."""
    if not phone:
        return None
    if len(phone) <= 6:
        return "*" * len(phone)
    return f"{phone[:3]}{'*' * (len(phone) - 7)}{phone[-4:]}"


def _normalize_codeword(word: str) -> str:
    """Normalize whitespace and case so stressed callers aren't penalized on casing."""
    return word.strip().casefold()


def hash_codeword(word: str, *, salt: bytes | None = None) -> tuple[str, str]:
    """Return `(salt_hex, hash_hex)` for `word` using salted `hashlib.scrypt`."""
    normalized = _normalize_codeword(word)
    if not normalized:
        raise ValueError("Codeword must not be empty.")
    salt_bytes = salt if salt is not None else secrets.token_bytes(16)
    digest = hashlib.scrypt(
        normalized.encode("utf-8"),
        salt=salt_bytes,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=_SCRYPT_DKLEN,
    )
    return salt_bytes.hex(), digest.hex()


def verify_codeword_against_hash(
    attempt: str | None,
    *,
    salt_hex: str,
    hash_hex: str,
    refused: bool = False,
) -> CodewordResult:
    """Verify an attempt in constant time; returns only `match`, `mismatch`, or `refused`."""
    if refused or attempt is None or not attempt.strip():
        return "refused"

    normalized = _normalize_codeword(attempt)
    computed = hashlib.scrypt(
        normalized.encode("utf-8"),
        salt=bytes.fromhex(salt_hex),
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=_SCRYPT_DKLEN,
    ).hex()
    if hmac.compare_digest(computed, hash_hex):
        return "match"
    return "mismatch"


def set_family_codeword(
    session: Session,
    word: str,
    *,
    codeword_id: str = "default",
) -> CoreCodeword:
    """Hash and upsert the family codeword without ever storing plaintext."""
    salt_hex, hash_hex = hash_codeword(word)
    now = int(time.time())
    existing = session.get(CoreCodeword, codeword_id)
    if existing is not None:
        existing.salt_hex = salt_hex
        existing.hash_hex = hash_hex
        existing.updated_at = now
        session.add(existing)
        session.commit()
        session.refresh(existing)
        return existing

    record = CoreCodeword(
        id=codeword_id,
        salt_hex=salt_hex,
        hash_hex=hash_hex,
        updated_at=now,
    )
    session.add(record)
    session.commit()
    session.refresh(record)
    return record


def verify_family_codeword(
    session: Session,
    attempt: str | None,
    *,
    refused: bool = False,
    codeword_id: str = "default",
) -> CodewordResult:
    """Verify `attempt` against the stored family codeword hash."""
    if refused or attempt is None or not attempt.strip():
        return "refused"
    record = session.get(CoreCodeword, codeword_id)
    if record is None:
        return "mismatch"
    return verify_codeword_against_hash(
        attempt,
        salt_hex=record.salt_hex,
        hash_hex=record.hash_hex,
        refused=False,
    )


def format_callback_data(token: str) -> str:
    """Format `cb:<token>` callback data for local simulator actions."""
    return f"{_CALLBACK_PREFIX}{token}"


def create_callback_token(
    session: Session,
    *,
    hold_id: str,
    contact_id: str,
    action: Literal["yes", "no", "link"],
    ttl_seconds: int,
    now: int | None = None,
) -> str:
    """Create a single-use `secrets.token_urlsafe(16)` verification token in `core_callbacks`."""
    current_ts = int(time.time()) if now is None else now
    token = secrets.token_urlsafe(16)
    row = CoreCallback(
        token=token,
        hold_id=hold_id,
        contact_id=contact_id,
        action=action,
        used=0,
        expires_at=current_ts + ttl_seconds,
        created_at=current_ts,
    )
    session.add(row)
    session.commit()
    return token


def consume_callback_token(
    session: Session,
    token_or_cb: str,
    *,
    now: int | None = None,
) -> CoreCallback | None:
    """Atomically consume a valid, unexpired callback token for an open hold."""
    token = token_or_cb.removeprefix(_CALLBACK_PREFIX).strip()
    if not token:
        return None
    current_ts = int(time.time()) if now is None else now

    stmt = text(
        """
        UPDATE core_callbacks
        SET used = 1
        WHERE token = :token
          AND used = 0
          AND expires_at > :now
          AND NOT EXISTS (
              SELECT 1 FROM core_holds
              WHERE core_holds.hold_id = core_callbacks.hold_id
                AND core_holds.closed = 1
          )
        """
    )
    result = session.execute(stmt, {"token": token, "now": current_ts})
    session.commit()
    if getattr(result, "rowcount", 0) != 1:
        return None

    session.expire_all()
    return session.get(CoreCallback, token)


def create_invite(
    session: Session,
    *,
    contact_id: str,
    ttl_seconds: int = 86400,
    now: int | None = None,
) -> CoreInvite:
    """Generate a single-use invite code for `contact_id`."""
    current_ts = int(time.time()) if now is None else now
    invite = CoreInvite(
        invite_code=secrets.token_urlsafe(12),
        contact_id=contact_id,
        used=0,
        expires_at=current_ts + ttl_seconds,
        created_at=current_ts,
    )
    session.add(invite)
    session.commit()
    session.refresh(invite)
    return invite


def consume_invite(
    session: Session,
    *,
    invite_code: str,
    phone_number: str,
    now: int | None = None,
) -> CoreContact | None:
    """Atomically redeem a single-use invite and bind `phone_number` to the contact."""
    normalized = normalize_phone_number(phone_number)
    if normalized is None:
        return None
    code = invite_code.strip()
    if not code:
        return None
    current_ts = int(time.time()) if now is None else now

    stmt = text(
        """
        UPDATE core_invites
        SET used = 1
        WHERE invite_code = :code
          AND used = 0
          AND expires_at > :now
        """
    )
    result = session.execute(stmt, {"code": code, "now": current_ts})
    if getattr(result, "rowcount", 0) != 1:
        session.commit()
        return None

    session.expire_all()
    invite = session.get(CoreInvite, code)
    if invite is None:
        session.commit()
        return None

    contact = session.get(CoreContact, invite.contact_id)
    if contact is None:
        session.commit()
        return None

    contact.phone_number = normalized
    session.add(contact)
    session.commit()
    session.refresh(contact)
    return contact
