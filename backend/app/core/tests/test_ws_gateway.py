"""End-to-end FastAPI TestClient WebSocket gateway tests (MR)."""

from __future__ import annotations

from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlmodel import Session, SQLModel, create_engine

import app.core.models  # noqa: F401
from app.core.models import CoreContact
from app.core.routers.ws_gateway import build_gateway_runtime, set_gateway_runtime
from app.core.security import set_family_codeword
from app.main import app
from app.shared.config import settings
from app.shared.db import get_session
from app.shared.event_bus import EventBus


@pytest.fixture()
def ws_env(tmp_path, monkeypatch: pytest.MonkeyPatch) -> Generator:
    db_file = tmp_path / "test_ws.db"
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
    sf = lambda: Session(test_engine)

    with sf() as db:
        set_family_codeword(db, "LotusRiver9")
        db.add(
            CoreContact(
                id="c-ws-1",
                name="Aarav",
                relation="Son",
                priority=0,
                phone_number="+919876543210",
            )
        )
        db.commit()

    monkeypatch.setattr(settings, "TV_RISK_ENGINE", "mock")
    monkeypatch.setattr(settings, "TV_TRANSPORT", "auto")
    monkeypatch.setattr(settings, "TV_MODE", "live")
    monkeypatch.setattr(settings, "TV_DEMO", True)

    bus = EventBus()
    runtime = build_gateway_runtime(
        bus=bus,
        session_factory=sf,
        circle_timeout_s=5.0,
        cooling_off_s=0.05,
        scenario_step_delay_s=0.01,
    )
    set_gateway_runtime(runtime)

    def _override_session():
        with sf() as db:
            yield db

    app.dependency_overrides[get_session] = _override_session
    try:
        yield runtime
    finally:
        set_gateway_runtime(None)
        app.dependency_overrides.clear()
        test_engine.dispose()


def test_ws_scenario_to_hold_mismatch_and_family_no_confirmed_scam(ws_env) -> None:
    client = TestClient(app)

    with client.websocket_connect("/ws/session/sess-e2e") as ws:
        ws.send_json(
            {
                "type": "session.start",
                "mode": "scenario",
                "lang": "en",
                "scenario_id": "digital_arrest",
            }
        )

        saw_high = False
        saw_codeword_hold = False
        for _ in range(15):
            msg = ws.receive_json()
            if msg["type"] == "risk.update" and msg["level"] == "high":
                assert msg["hold_recommended"] is True
                assert msg["stage"]["script"] == "digital_arrest"
                saw_high = True
            elif msg["type"] == "hold.state" and msg["status"] == "codeword":
                saw_codeword_hold = True
            if saw_high and saw_codeword_hold:
                break

        assert saw_high is True
        assert saw_codeword_hold is True

        # Caller gives wrong code word
        ws.send_json({"type": "hold.codeword_attempt", "answer_text": "wrong-word"})

        saw_awaiting = False
        saw_critical = False
        saw_fallback = False
        for _ in range(10):
            msg = ws.receive_json()
            if msg["type"] == "system.mode":
                assert msg["fallback"] == "local_simulator"
                assert msg["reason"] == "sms_unconfigured_demo"
                saw_fallback = True
            elif msg["type"] == "hold.state" and msg["status"] == "awaiting_circle":
                saw_awaiting = True
            elif msg["type"] == "risk.update" and msg["level"] == "critical":
                saw_critical = True
            if saw_awaiting and saw_critical and saw_fallback:
                break

        assert saw_awaiting is True
        assert saw_critical is True
        assert saw_fallback is True

        # Family responds "Not me" via local simulator API using single-use cb:<token>
        pending = client.get("/api/core/family/pending").json()
        assert len(pending) == 1
        no_token = pending[0]["no_token"]
        assert no_token.startswith("cb:")

        reply_resp = client.post("/api/core/family/reply", json={"token": no_token})
        assert reply_resp.status_code == 200
        assert reply_resp.json()["action"] == "no"
        assert reply_resp.json()["accepted"] is True

        statuses: list[str] = []
        for _ in range(5):
            msg = ws.receive_json()
            if msg["type"] == "hold.state":
                statuses.append(msg["status"])
            if "confirmed_scam" in statuses and "cooling_off" in statuses:
                break

        assert "confirmed_scam" in statuses
        assert "cooling_off" in statuses

        ws.send_json({"type": "hold.user_action", "action": "end_call"})


def test_ws_quick_check_and_genuine_urgent_scenario(ws_env) -> None:
    client = TestClient(app)

    # 1. Quick Check with OTP + secrecy reaches high with audio reliability 0
    with client.websocket_connect("/ws/session/sess-qc") as ws:
        ws.send_json(
            {
                "type": "quick.submit",
                "answers": {
                    "who": "police-CBI-customs",
                    "ask": "OTP-PIN",
                    "behaviour": "secrecy",
                    "origin": "unknown",
                },
            }
        )
        risk_msg = ws.receive_json()
        assert risk_msg["type"] == "risk.update"
        assert risk_msg["level"] in {"high", "critical"}
        assert risk_msg["lanes"]["audio"]["reliability"] == 0.0
        assert risk_msg["hold_recommended"] is True

    # 2. genuine_urgent scenario stays at caution with no Safety Hold
    with client.websocket_connect("/ws/session/sess-gen") as ws:
        ws.send_json(
            {
                "type": "session.start",
                "mode": "scenario",
                "lang": "en",
                "scenario_id": "genuine_urgent",
            }
        )
        risk_levels: list[str] = []
        hold_msgs: list[dict] = []
        for _ in range(4):
            msg = ws.receive_json()
            if msg["type"] == "risk.update":
                risk_levels.append(msg["level"])
            elif msg["type"] == "hold.state":
                hold_msgs.append(msg)
        assert "caution" in risk_levels
        assert "high" not in risk_levels
        assert hold_msgs == []


def test_ws_live_binary_pcm16_frames_advance_mock_engine(ws_env) -> None:
    client = TestClient(app)

    with client.websocket_connect("/ws/session/sess-live") as ws:
        ws.send_json({"type": "session.start", "mode": "live", "lang": "en"})
        ws.send_json(
            {
                "type": "audio.config",
                "format": "pcm_s16le",
                "sample_rate": 16000,
                "channels": 1,
                "frame_bytes": 3200,
            }
        )
        # Receive initial step 0
        saw_low = False
        for _ in range(3):
            m = ws.receive_json()
            if m["type"] == "risk.update" and m["level"] == "low":
                saw_low = True
                break
        assert saw_low is True

        # Send 92 frames of 100ms PCM16 (9,100 ms total) -> crosses 4500ms and 9000ms thresholds
        frame = b"\x00" * 3200
        for _ in range(92):
            ws.send_bytes(frame)

        levels: list[str] = []
        for _ in range(10):
            m = ws.receive_json()
            if m["type"] == "risk.update":
                levels.append(m["level"])
            if "high" in levels:
                break
        assert "caution" in levels
        assert "high" in levels


def test_ws_sms_verify_link_releases_hold_in_real_time(tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:
    import httpx
    from sqlmodel import select
    from app.core.models import CoreCallback
    from app.core.transports.sms_transport import SMSTransport

    db_file = tmp_path / "test_ws_sms.db"
    test_engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    SQLModel.metadata.create_all(test_engine)
    sf = lambda: Session(test_engine)

    with sf() as db:
        set_family_codeword(db, "LotusRiver9")
        db.add(
            CoreContact(
                id="c-sms-ws",
                name="Aarav",
                relation="Son",
                priority=0,
                phone_number="+919876543210",
            )
        )
        db.commit()

    monkeypatch.setattr(settings, "TV_RISK_ENGINE", "mock")
    monkeypatch.setattr(settings, "TV_TRANSPORT", "sms")
    monkeypatch.setattr(settings, "TV_SMS_PROVIDER", "twilio")
    monkeypatch.setattr(settings, "TWILIO_ACCOUNT_SID", "AC_TEST")
    monkeypatch.setattr(settings, "TWILIO_AUTH_TOKEN", "AUTH_TEST")
    monkeypatch.setattr(settings, "TWILIO_FROM_NUMBER", "+14155550100")
    monkeypatch.setattr(settings, "TV_DEMO", False)

    sent_sms: list[str] = []

    def _sms_handler(req: httpx.Request) -> httpx.Response:
        sent_sms.append(req.content.decode("utf-8"))
        return httpx.Response(201, json={"sid": "SM_WS"})

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(_sms_handler))
    bus = EventBus()
    runtime = build_gateway_runtime(
        bus=bus,
        session_factory=sf,
        circle_timeout_s=5.0,
        cooling_off_s=0.05,
        scenario_step_delay_s=0.01,
    )
    from app.core.transports.registry import get_active_sms_transport

    active_sms = get_active_sms_transport()
    assert active_sms is not None
    active_sms._http_client = mock_http
    set_gateway_runtime(runtime)

    def _override_session():
        with sf() as db:
            yield db

    app.dependency_overrides[get_session] = _override_session
    try:
        client = TestClient(app)
        with client.websocket_connect("/ws/session/sess-sms-ws") as ws:
            ws.send_json(
                {
                    "type": "session.start",
                    "mode": "scenario",
                    "lang": "en",
                    "scenario_id": "digital_arrest",
                }
            )
            for _ in range(15):
                msg = ws.receive_json()
                if msg["type"] == "hold.state" and msg["status"] == "codeword":
                    break

            ws.send_json({"type": "hold.codeword_attempt", "answer_text": "wrong"})
            for _ in range(10):
                msg = ws.receive_json()
                if msg["type"] == "hold.state" and msg["status"] == "awaiting_circle":
                    break

            assert len(sent_sms) == 1
            with sf() as db:
                cb = list(db.exec(select(CoreCallback)).all())[0]
                tok = cb.token

            # Family simulator must be 403 when TV_DEMO=False
            assert client.get("/api/core/family/pending").status_code == 403

            resp = client.post(
                f"/api/core/circle-verify/{tok}/respond",
                json={"action": "yes", "confirmed": True},
            )
            assert resp.status_code == 200
            assert resp.json()["hold_status"] == "released"

            released = False
            for _ in range(5):
                msg = ws.receive_json()
                if msg["type"] == "hold.state" and msg["status"] == "released":
                    released = True
                    break
            assert released is True
    finally:
        set_gateway_runtime(None)
        app.dependency_overrides.clear()
        test_engine.dispose()
