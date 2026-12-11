"""Tests for SMSTransport, LocalTransport, AutoTransport, SMS verify link endpoints, and /api/core/family/*."""

from __future__ import annotations

import asyncio
import json
import time
from collections.abc import Generator

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlmodel import Session, SQLModel, create_engine, select

import app.core.models  # noqa: F401
from app.core.mocks.mock_risk_engine import NoOpAuditLog
from app.core.models import CoreCallback, CoreContact, CoreHold
from app.core.orchestration.hold_manager import HoldManager
from app.core.transports.auto_transport import AutoTransport
from app.core.transports.local_transport import LocalTransport
from app.core.transports.registry import set_active_hold_manager
from app.core.transports.sms_transport import PROMPT_TEXT, SMSTransport
from app.main import app
from app.shared.config import settings
from app.shared.db import get_session
from app.shared.event_bus import EventBus
from app.shared.interfaces import Contact


@pytest.fixture()
def session_factory(tmp_path) -> Generator:
    db_file = tmp_path / "test_transports.db"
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
    yield lambda: Session(test_engine)
    test_engine.dispose()


@pytest.mark.anyio
async def test_local_transport_and_family_sim_reply_flow(
    session_factory, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "TV_DEMO", True)
    bus = EventBus()
    audit = NoOpAuditLog()
    local = LocalTransport(session_factory=session_factory, ttl_seconds=60)

    with session_factory() as db:
        contact = CoreContact(
            id="c-fam-1",
            name="Aarav",
            relation="Son",
            priority=0,
            phone_number="+919876543210",
        )
        db.add(contact)
        db.commit()

    manager = HoldManager(
        local,
        bus,
        audit,
        session_factory=session_factory,
        verify_codeword_fn=lambda _a: "mismatch",
        circle_timeout_s=5.0,
        cooling_off_s=5.0,
    )
    set_active_hold_manager(manager)

    def _override_session():
        with session_factory() as db:
            yield db

    app.dependency_overrides[get_session] = _override_session
    try:
        async with bus.subscription("sess-fam") as q:
            await manager.start_hold(
                hold_id="hold-fam",
                session_id="sess-fam",
                risk_level="high",
                contacts=[Contact(id="c-fam-1", name="Aarav", phone_number="+919876543210", priority=0)],
            )
            assert (await q.get())["status"] == "codeword"

            await manager.submit_codeword("hold-fam", answer_text="wrong")
            ev_await = await q.get()
            assert ev_await["status"] == "awaiting_circle"

            client = TestClient(app)
            pending_resp = client.get("/api/core/family/pending")
            assert pending_resp.status_code == 200
            prompts = pending_resp.json()
            assert len(prompts) == 1
            assert prompts[0]["hold_id"] == "hold-fam"
            assert prompts[0]["contact_name"] == "Aarav"
            assert prompts[0]["text"] == PROMPT_TEXT
            yes_tok = prompts[0]["yes_token"]
            no_tok = prompts[0]["no_token"]
            assert yes_tok.startswith("cb:")
            assert no_tok.startswith("cb:")

            reply_resp = client.post("/api/core/family/reply", json={"token": yes_tok})
            assert reply_resp.status_code == 200
            assert reply_resp.json() == {
                "accepted": True,
                "hold_id": "hold-fam",
                "contact_id": "c-fam-1",
                "action": "yes",
            }

            ev_rel = await q.get()
            assert ev_rel["status"] == "released"

            # Replay and sibling token must both be rejected
            assert client.post("/api/core/family/reply", json={"token": yes_tok}).status_code == 409
            assert client.post("/api/core/family/reply", json={"token": no_tok}).status_code == 409
            assert client.get("/api/core/family/pending").json() == []
    finally:
        set_active_hold_manager(None)
        app.dependency_overrides.clear()
        await manager.close()


def test_family_sim_blocked_outside_demo_mode(session_factory, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "TV_DEMO", False)

    def _override_session():
        with session_factory() as db:
            yield db

    app.dependency_overrides[get_session] = _override_session
    try:
        client = TestClient(app)
        assert client.get("/api/core/family/pending").status_code == 403
        assert client.post("/api/core/family/reply", json={"token": "cb:anything"}).status_code == 403
    finally:
        app.dependency_overrides.clear()


@pytest.mark.anyio
async def test_sms_transport_twilio_dispatch_and_verify_link_flow(session_factory) -> None:
    dispatched: list[dict[str, str]] = []

    def _handler(request: httpx.Request) -> httpx.Response:
        body = request.content.decode("utf-8")
        dispatched.append({"url": str(request.url), "body": body})
        return httpx.Response(201, json={"sid": "SM123456"})

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(_handler))
    sms = SMSTransport(
        provider="twilio",
        public_base_url="https://trustvoice.example",
        session_factory=session_factory,
        ttl_seconds=60,
        http_client=mock_http,
        twilio_account_sid="AC_TEST",
        twilio_auth_token="AUTH_TEST",
        twilio_from_number="+14155550100",
    )

    with session_factory() as db:
        db.add(
            CoreContact(
                id="c-sms-1",
                name="Rohan",
                relation="Brother",
                priority=0,
                phone_number="+919876543210",
            )
        )
        db.commit()

    bus = EventBus()
    audit = NoOpAuditLog()
    manager = HoldManager(
        sms,
        bus,
        audit,
        session_factory=session_factory,
        verify_codeword_fn=lambda _a: "mismatch",
        circle_timeout_s=5.0,
        cooling_off_s=0.05,
    )
    set_active_hold_manager(manager)

    def _override_session():
        with session_factory() as db:
            yield db

    app.dependency_overrides[get_session] = _override_session
    try:
        async with bus.subscription("sess-sms") as q:
            await manager.start_hold(
                hold_id="hold-sms",
                session_id="sess-sms",
                risk_level="high",
                contacts=[Contact(id="c-sms-1", name="Rohan", phone_number="+919876543210", priority=0)],
            )
            assert (await q.get())["status"] == "codeword"

            await manager.submit_codeword("hold-sms", answer_text="wrong")
            assert (await q.get())["status"] == "awaiting_circle"

            assert len(dispatched) == 1
            assert "AC_TEST/Messages.json" in dispatched[0]["url"]
            assert "%2B919876543210" in dispatched[0]["body"]

            with session_factory() as db:
                callbacks = list(db.exec(select(CoreCallback).where(CoreCallback.hold_id == "hold-sms")).all())
                assert len(callbacks) == 1
                tok = callbacks[0].token
                assert callbacks[0].action == "link"
                assert f"%2Fcircle-verify%2F{tok}" in dispatched[0]["body"]

            client = TestClient(app)

            # 1. GET link metadata twice -> does not consume token
            meta1 = client.get(f"/api/core/circle-verify/{tok}")
            meta2 = client.get(f"/api/core/circle-verify/{tok}")
            assert meta1.status_code == 200
            assert meta2.status_code == 200
            assert meta1.json()["valid"] is True
            assert meta1.json()["state"] == "valid"
            assert meta1.json()["contact_name"] == "Rohan"

            # 2. Missing explicit confirmation must fail with 400 and preserve token
            unconfirmed = client.post(
                f"/api/core/circle-verify/{tok}/respond",
                json={"action": "no", "confirmed": False},
            )
            assert unconfirmed.status_code == 400
            assert client.get(f"/api/core/circle-verify/{tok}").json()["state"] == "valid"

            # 3. Confirm "No, it's not me" -> confirms scam + cooling off
            confirmed = client.post(
                f"/api/core/circle-verify/{tok}/respond",
                json={"action": "no", "confirmed": True},
            )
            assert confirmed.status_code == 200
            body = confirmed.json()
            assert body["accepted"] is True
            assert body["action"] == "no"
            assert body["contact_id"] == "c-sms-1"
            assert body["hold_status"] == "cooling_off"

            assert (await q.get())["status"] == "confirmed_scam"
            assert (await q.get())["status"] == "cooling_off"

            # 4. Replay after use must fail (409) and GET reports state=used
            assert (
                client.post(
                    f"/api/core/circle-verify/{tok}/respond",
                    json={"action": "yes", "confirmed": True},
                ).status_code
                == 409
            )
            assert client.get(f"/api/core/circle-verify/{tok}").json()["state"] == "used"
    finally:
        set_active_hold_manager(None)
        app.dependency_overrides.clear()
        await manager.close()
        await mock_http.aclose()


@pytest.mark.anyio
async def test_sms_transport_india_gateways_webhook_and_failure_invalidation(session_factory) -> None:
    calls: list[dict[str, object]] = []

    def _handler(request: httpx.Request) -> httpx.Response:
        calls.append({"url": str(request.url), "json": json.loads(request.content.decode("utf-8"))})
        if "fail-webhook" in str(request.url):
            return httpx.Response(502, text="Gateway down")
        return httpx.Response(200, json={"return": True})

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(_handler))

    with session_factory() as db:
        db.add(CoreContact(id="c-gw-1", name="Meera", relation="Daughter", priority=0, phone_number="+919812345678"))
        db.commit()

    # Fast2SMS
    fast2 = SMSTransport(
        provider="fast2sms",
        public_base_url="https://app.trustvoice.in",
        session_factory=session_factory,
        http_client=mock_http,
        sms_api_key="FAST_KEY",
    )
    await fast2.send_prompt(
        "hold-f2s",
        Contact(id="c-gw-1", name="Meera", phone_number="+919812345678", priority=0),
        "circle.prompt",
    )
    assert "fast2sms.com" in str(calls[-1]["url"])
    assert calls[-1]["json"]["numbers"] == "9812345678"

    # Webhook failure invalidates generated token and raises
    failing_wh = SMSTransport(
        provider="webhook",
        public_base_url="https://app.trustvoice.in",
        session_factory=session_factory,
        http_client=mock_http,
        sms_webhook_url="https://sms.example/fail-webhook",
    )
    with pytest.raises(RuntimeError, match="502"):
        await failing_wh.send_prompt(
            "hold-fail-tok",
            Contact(id="c-gw-1", name="Meera", phone_number="+919812345678", priority=0),
            "circle.prompt",
        )
    with session_factory() as db:
        rows = list(db.exec(select(CoreCallback).where(CoreCallback.hold_id == "hold-fail-tok")).all())
        assert len(rows) == 1
        assert rows[0].used == 1

    await mock_http.aclose()


@pytest.mark.anyio
async def test_auto_transport_sms_failure_never_fakes_delivery_or_releases_hold(
    session_factory, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "TV_DEMO", False)
    bus = EventBus()
    local = LocalTransport(session_factory=session_factory, ttl_seconds=60)

    def _failing_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, text="Twilio outage")

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(_failing_handler))
    failing_sms = SMSTransport(
        provider="twilio",
        public_base_url="https://app.trustvoice.in",
        session_factory=session_factory,
        http_client=mock_http,
        twilio_account_sid="AC_TEST",
        twilio_auth_token="AUTH",
        twilio_from_number="+14155550100",
    )

    auto_sms = AutoTransport(
        sms=failing_sms,
        local=local,
        bus=bus,
        mode="sms",
        sms_timeout_s=1.0,
        session_factory=session_factory,
    )

    manager = HoldManager(
        auto_sms,
        bus,
        NoOpAuditLog(),
        session_factory=session_factory,
        verify_codeword_fn=lambda _a: "mismatch",
        circle_timeout_s=5.0,
        cooling_off_s=5.0,
    )
    try:
        async with bus.subscription("sess-sms-fail") as q:
            await manager.start_hold(
                hold_id="hold-sms-fail",
                session_id="sess-sms-fail",
                risk_level="high",
                contacts=[Contact(id="c1", name="Aarav", phone_number="+919876543210", priority=0)],
            )
            assert (await q.get())["status"] == "codeword"

            await manager.submit_codeword("hold-sms-fail", answer_text="wrong")
            ev1 = await q.get()
            ev2 = await q.get()
            events = [ev1, ev2]
            mode_evts = [e for e in events if e.get("type") == "system.mode"]
            hold_evts = [e for e in events if e.get("status")]
            assert mode_evts and mode_evts[0]["fallback"] == "sms_delivery_failed"
            assert hold_evts and hold_evts[0]["status"] == "awaiting_circle"
            # Hold remains active, NOT released and NO local simulator token created
            with session_factory() as db:
                hold = db.get(CoreHold, "hold-sms-fail")
                assert hold is not None and hold.status == "awaiting_circle" and not hold.closed
                cbs = list(db.exec(select(CoreCallback).where(CoreCallback.hold_id == "hold-sms-fail")).all())
                assert len(cbs) == 1
                assert cbs[0].action == "link"
                assert cbs[0].used == 1
    finally:
        await manager.close()
        await mock_http.aclose()


@pytest.mark.anyio
async def test_sms_verify_expired_and_superseded_contact_blocked(session_factory) -> None:
    def _ok_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(201, json={"sid": "SM_OK"})

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(_ok_handler))
    sms = SMSTransport(
        provider="twilio",
        public_base_url="https://app.trustvoice.in",
        session_factory=session_factory,
        ttl_seconds=60,
        http_client=mock_http,
        twilio_account_sid="AC_TEST",
        twilio_auth_token="AUTH",
        twilio_from_number="+14155550100",
    )

    with session_factory() as db:
        db.add(CoreContact(id="c-1", name="Aarav", relation="Son", priority=0, phone_number="+919876543210"))
        db.add(CoreContact(id="c-2", name="Meera", relation="Daughter", priority=1, phone_number="+919823011224"))
        db.commit()

    bus = EventBus()
    manager = HoldManager(
        sms,
        bus,
        NoOpAuditLog(),
        session_factory=session_factory,
        verify_codeword_fn=lambda _a: "mismatch",
        circle_timeout_s=0.15,
        cooling_off_s=0.05,
    )
    set_active_hold_manager(manager)

    def _override_session():
        with session_factory() as db:
            yield db

    app.dependency_overrides[get_session] = _override_session
    try:
        await manager.start_hold(
            hold_id="hold-esc",
            session_id="sess-esc",
            risk_level="high",
            contacts=[
                Contact(id="c-1", name="Aarav", phone_number="+919876543210", priority=0),
                Contact(id="c-2", name="Meera", phone_number="+919823011224", priority=1),
            ],
        )
        await manager.submit_codeword("hold-esc", answer_text="wrong")

        # Wait past first contact timeout (0.15s) so HoldManager escalates to c-2
        await asyncio.sleep(0.25)
        with session_factory() as db:
            hold = db.get(CoreHold, "hold-esc")
            assert hold is not None
            assert hold.escalation_idx == 1

        with session_factory() as db:
            rows = list(db.exec(select(CoreCallback).where(CoreCallback.hold_id == "hold-esc")).all())
            by_contact = {r.contact_id: r for r in rows}
            tok_c1 = by_contact["c-1"].token
            tok_c2 = by_contact["c-2"].token

        client = TestClient(app)
        # c-1's link is superseded once escalation moved to c-2
        c1_status = client.get(f"/api/core/circle-verify/{tok_c1}").json()
        assert c1_status["valid"] is False
        assert c1_status["state"] == "superseded"
        assert (
            client.post(
                f"/api/core/circle-verify/{tok_c1}/respond",
                json={"action": "yes", "confirmed": True},
            ).status_code
            == 409
        )

        # Explicitly expire c-2's token in DB and verify 409 + state=expired
        with session_factory() as db:
            row2 = db.get(CoreCallback, tok_c2)
            assert row2 is not None
            row2.expires_at = int(time.time()) - 5
            db.add(row2)
            db.commit()

        c2_status = client.get(f"/api/core/circle-verify/{tok_c2}").json()
        assert c2_status["valid"] is False
        assert c2_status["state"] == "expired"
        assert (
            client.post(
                f"/api/core/circle-verify/{tok_c2}/respond",
                json={"action": "yes", "confirmed": True},
            ).status_code
            == 409
        )
    finally:
        set_active_hold_manager(None)
        app.dependency_overrides.clear()
        await manager.close()
        await mock_http.aclose()
