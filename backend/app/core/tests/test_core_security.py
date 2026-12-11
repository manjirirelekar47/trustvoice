"""Unit & API tests for core scrypt verification, single-use tokens, and guardrails."""

from __future__ import annotations

import time
from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlmodel import Session, SQLModel, create_engine

import app.core.models  # noqa: F401
from app.core.models import CoreCallback, CoreCodeword, CoreContact, CoreHold
from app.core.orchestration.guardrails import can_release
from app.core.security import (
    consume_callback_token,
    consume_invite,
    create_callback_token,
    create_invite,
    format_callback_data,
    hash_codeword,
    set_family_codeword,
    verify_codeword_against_hash,
    verify_family_codeword,
)
from app.main import app
from app.shared.db import get_session


@pytest.fixture()
def db_session(tmp_path) -> Generator[Session, None, None]:
    db_file = tmp_path / "test_core.db"
    test_engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )

    @event.listens_for(test_engine, "connect")
    def _wal_fk(conn, _rec) -> None:
        cur = conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL;")
        cur.execute("PRAGMA foreign_keys=ON;")
        cur.close()

    SQLModel.metadata.create_all(test_engine)
    with Session(test_engine) as session:
        yield session
    test_engine.dispose()


def test_scrypt_hash_salted_and_never_stores_plaintext(db_session: Session) -> None:
    secret_word = "MangoRiver42"
    salt1, hash1 = hash_codeword(secret_word)
    salt2, hash2 = hash_codeword(secret_word)

    assert salt1 != salt2
    assert hash1 != hash2
    assert secret_word.lower() not in hash1

    record = set_family_codeword(db_session, secret_word)
    assert record.salt_hex != ""
    assert record.hash_hex != ""
    assert secret_word not in record.hash_hex
    assert secret_word.lower() not in record.hash_hex

    assert verify_family_codeword(db_session, "  mangoriver42 ") == "match"
    assert verify_family_codeword(db_session, "wrongword") == "mismatch"
    assert verify_family_codeword(db_session, "", refused=False) == "refused"
    assert verify_family_codeword(db_session, "MangoRiver42", refused=True) == "refused"

    assert (
        verify_codeword_against_hash(
            "MangoRiver42",
            salt_hex=salt1,
            hash_hex=hash1,
        )
        == "match"
    )


def test_callback_token_under_64_bytes_and_blocks_replay(db_session: Session) -> None:
    now = 1_700_000_000
    token = create_callback_token(
        db_session,
        hold_id="hold-1",
        contact_id="contact-1",
        action="yes",
        ttl_seconds=60,
        now=now,
    )
    cb_data = format_callback_data(token)
    assert cb_data.startswith("cb:")
    assert len(cb_data.encode("utf-8")) <= 64

    consumed = consume_callback_token(db_session, cb_data, now=now + 5)
    assert consumed is not None
    assert consumed.action == "yes"
    assert consumed.used == 1

    # Replay attempt must be rejected
    replay = consume_callback_token(db_session, cb_data, now=now + 6)
    assert replay is None


def test_callback_token_rejects_expired_and_closed_hold(db_session: Session) -> None:
    now = 1_700_000_000
    expired_tok = create_callback_token(
        db_session,
        hold_id="hold-exp",
        contact_id="c1",
        action="yes",
        ttl_seconds=20,
        now=now,
    )
    assert consume_callback_token(db_session, expired_tok, now=now + 20) is None
    assert consume_callback_token(db_session, expired_tok, now=now + 25) is None
    row = db_session.get(CoreCallback, expired_tok)
    assert row is not None and row.used == 0

    closed_hold = CoreHold(
        hold_id="hold-closed",
        session_id="sess-1",
        risk_level="high",
        status="held_no_reply",
        outcome="held_no_reply",
        closed=True,
    )
    db_session.add(closed_hold)
    db_session.commit()

    closed_tok = create_callback_token(
        db_session,
        hold_id="hold-closed",
        contact_id="c1",
        action="yes",
        ttl_seconds=60,
        now=now,
    )
    assert consume_callback_token(db_session, closed_tok, now=now + 5) is None


def test_single_use_invite_consumes_once(db_session: Session) -> None:
    now = int(time.time())
    contact = CoreContact(name="Aarav", relation="Son", priority=0)
    db_session.add(contact)
    db_session.commit()

    invite = create_invite(db_session, contact_id=contact.id, ttl_seconds=300, now=now)
    linked = consume_invite(
        db_session,
        invite_code=invite.invite_code,
        phone_number="9876543210",
        now=now + 10,
    )
    assert linked is not None
    assert linked.phone_number == "+919876543210"

    # Second use must fail
    assert (
        consume_invite(
            db_session,
            invite_code=invite.invite_code,
            phone_number="+919811111111",
            now=now + 15,
        )
        is None
    )


def test_can_release_guardrails() -> None:
    # Codeword match releases ONLY below critical
    assert can_release({"codeword": "match", "risk_level": "low"}) is True
    assert can_release({"codeword": "match", "risk_level": "caution"}) is True
    assert can_release({"codeword": "match", "risk_level": "high"}) is True
    assert can_release({"codeword": "match", "risk_level": "critical"}) is False

    # Mismatch / refusal never release
    assert can_release({"codeword": "mismatch", "risk_level": "high"}) is False
    assert can_release({"codeword": "refused", "risk_level": "low"}) is False

    # Valid consumed trusted-contact "yes" releases even at critical
    assert (
        can_release(
            {
                "codeword": "mismatch",
                "risk_level": "critical",
                "circle_reply": "yes",
                "circle_token_valid": True,
            }
        )
        is True
    )

    # Unvalidated / replayed / invalid token "yes" never releases
    assert (
        can_release(
            {
                "codeword": "mismatch",
                "risk_level": "high",
                "circle_reply": "yes",
                "circle_token_valid": False,
            }
        )
        is False
    )
    assert can_release({"risk_level": "high", "circle_reply": "yes"}) is False

    # Timeout and "no" NEVER release
    assert can_release({"risk_level": "caution", "circle_reply": "timeout"}) is False
    assert (
        can_release(
            {
                "risk_level": "caution",
                "circle_reply": "timeout",
                "circle_token_valid": True,
            }
        )
        is False
    )
    assert (
        can_release(
            {
                "risk_level": "high",
                "circle_reply": "no",
                "circle_token_valid": True,
            }
        )
        is False
    )

    # Late "yes" after hold closed or escalated never releases
    assert (
        can_release(
            {
                "risk_level": "high",
                "circle_reply": "yes",
                "circle_token_valid": True,
                "closed": True,
            }
        )
        is False
    )
    assert (
        can_release(
            {
                "risk_level": "high",
                "circle_reply": "yes",
                "circle_token_valid": True,
                "outcome": "held_no_reply",
            }
        )
        is False
    )


def test_core_api_crud_invite_codeword_and_holds(db_session: Session) -> None:
    def _override_session() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_session] = _override_session
    try:
        client = TestClient(app)

        # Contacts CRUD
        create_resp = client.post(
            "/api/core/contacts",
            json={"name": "Meera", "relation": "Daughter", "priority": 1, "phone_number": "9876543210"},
        )
        assert create_resp.status_code == 201
        contact = create_resp.json()
        cid = contact["id"]
        assert contact["phone_number"] == "+919876543210"
        assert contact["sms_ready"] is True

        # Invalid mobile number rejected
        bad_resp = client.post(
            "/api/core/contacts",
            json={"name": "Bad", "relation": "Friend", "priority": 2, "phone_number": "123"},
        )
        assert bad_resp.status_code == 422

        list_resp = client.get("/api/core/contacts")
        assert list_resp.status_code == 200
        assert len(list_resp.json()) == 1

        patch_resp = client.patch(f"/api/core/contacts/{cid}", json={"priority": 0})
        assert patch_resp.status_code == 200
        assert patch_resp.json()["priority"] == 0

        # Invite generation (SMS verification link binding)
        inv_resp = client.post(f"/api/core/contacts/{cid}/invite")
        assert inv_resp.status_code == 200
        inv_data = inv_resp.json()
        assert inv_data["contact_id"] == cid
        assert len(inv_data["invite_code"]) >= 10

        # Codeword setter never echoes plaintext
        assert client.get("/api/core/codeword/status").json()["configured"] is False
        cw_resp = client.post("/api/core/codeword", json={"codeword": "SaffronLotus9"})
        assert cw_resp.status_code == 200
        assert cw_resp.json()["configured"] is True
        assert "SaffronLotus9" not in cw_resp.text
        stored = db_session.get(CoreCodeword, "default")
        assert stored is not None

        # Hold getter
        db_session.add(
            CoreHold(
                hold_id="h-api-1",
                session_id="s-api-1",
                risk_level="high",
                status="codeword",
            )
        )
        db_session.commit()
        hold_resp = client.get("/api/core/holds/h-api-1")
        assert hold_resp.status_code == 200
        assert hold_resp.json()["status"] == "codeword"

        # Delete contact (with existing invite)
        del_resp = client.delete(f"/api/core/contacts/{cid}")
        assert del_resp.status_code == 200
        assert del_resp.json()["deleted"] is True
    finally:
        app.dependency_overrides.clear()
