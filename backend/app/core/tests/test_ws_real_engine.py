"""Tests verifying WS gateway uses RealRiskEngine when TV_RISK_ENGINE=real and streams PCM16 E2E."""

from __future__ import annotations

from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlmodel import Session, SQLModel, create_engine

import app.core.models  # noqa: F401
from app.core.mocks.mock_risk_engine import MockRiskEngine
from app.core.models import CoreContact
from app.core.routers.ws_gateway import (
    _resolve_risk_engine,
    build_gateway_runtime,
    set_gateway_runtime,
)
from app.core.security import set_family_codeword
from app.main import app
from app.risk.audit_log import SQLiteAuditLog
from app.risk.engine import RealRiskEngine, decode_wav_to_pcm16_16k
from app.shared.config import settings
from app.shared.db import get_session
from app.shared.event_bus import EventBus

REPO_ROOT = Path(__file__).resolve().parents[4]


def test_resolve_risk_engine_uses_real_and_never_falls_back_silently(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "TV_RISK_ENGINE", "real")
    bus = EventBus()
    resolved = _resolve_risk_engine(bus)
    assert isinstance(resolved, RealRiskEngine)
    assert not isinstance(resolved, MockRiskEngine)

    import importlib

    real_import = importlib.import_module

    def broken_import(name: str, package: str | None = None):
        if name == "app.risk.engine":
            raise ImportError("simulated real engine load failure")
        return real_import(name, package)

    monkeypatch.setattr(importlib, "import_module", broken_import)
    with pytest.raises(ImportError, match="simulated real engine load failure"):
        _resolve_risk_engine(bus)


@pytest.fixture()
def real_ws_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Generator:
    db_file = tmp_path / "test_real_ws.db"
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
        set_family_codeword(db, "mango-42")
        db.add(CoreContact(id="c-real-1", name="Rohan", relation="Son", priority=0))
        db.commit()

    monkeypatch.setattr(settings, "TV_RISK_ENGINE", "real")
    monkeypatch.setattr(settings, "TV_TRANSPORT", "local")
    monkeypatch.setattr(settings, "TV_MODE", "live")
    monkeypatch.setattr(settings, "TV_DEMO", True)

    bus = EventBus()
    audit = SQLiteAuditLog(db_engine=test_engine, bus=bus)
    engine = RealRiskEngine(bus=bus, audit=audit, scenario_step_delay_s=0.05)
    runtime = build_gateway_runtime(
        bus=bus,
        session_factory=sf,
        risk_engine=engine,
        audit_log=audit,
        circle_timeout_s=5.0,
        cooling_off_s=0.05,
    )
    set_gateway_runtime(runtime)

    def _override_session():
        with sf() as db:
            yield db

    app.dependency_overrides[get_session] = _override_session
    try:
        yield runtime, audit
    finally:
        set_gateway_runtime(None)
        app.dependency_overrides.clear()
        test_engine.dispose()


def test_ws_real_engine_streams_wav_frames_and_triggers_hold(real_ws_env) -> None:
    runtime, audit = real_ws_env
    assert isinstance(runtime.risk_engine, RealRiskEngine)
    client = TestClient(app)

    wav_path = REPO_ROOT / "demo" / "audio" / "courier_cash.wav"
    pcm16, _ = decode_wav_to_pcm16_16k(wav_path.read_bytes())

    with client.websocket_connect("/ws/session/real-live-wav") as ws:
        ws.send_json(
            {
                "type": "session.start",
                "mode": "live",
                "lang": "en",
                "caller_number": "unknown",
                "local_time": "2026-12-11T15:00:00+05:30",
            }
        )
        ws.send_json(
            {
                "type": "audio.config",
                "format": "pcm_s16le",
                "sample_rate": 16000,
                "channels": 1,
                "frame_bytes": 3200,
            }
        )

        # Stream exact 3,200-byte frames (100 ms each)
        for off in range(0, len(pcm16), 3200):
            chunk = pcm16[off : off + 3200]
            if len(chunk) == 3200:
                ws.send_bytes(chunk)

        saw_transcript = False
        saw_high_or_crit = False
        saw_codeword_hold = False
        for _ in range(60):
            msg = ws.receive_json()
            if msg["type"] == "transcript.partial" and msg["text"].strip():
                saw_transcript = True
            elif msg["type"] == "risk.update" and msg["level"] in {"high", "critical"}:
                assert msg["hold_recommended"] is True
                saw_high_or_crit = True
            elif msg["type"] == "hold.state" and msg["status"] == "codeword":
                saw_codeword_hold = True
            if saw_transcript and saw_high_or_crit and saw_codeword_hold:
                break

        assert saw_transcript is True
        assert saw_high_or_crit is True
        assert saw_codeword_hold is True

        # Wrong codeword -> escalates to Trusted Circle local simulator
        ws.send_json({"type": "hold.codeword_attempt", "answer_text": "wrong-word"})
        saw_awaiting = False
        for _ in range(15):
            msg = ws.receive_json()
            if msg["type"] == "hold.state" and msg["status"] == "awaiting_circle":
                saw_awaiting = True
                break
        assert saw_awaiting is True

        ws.send_json({"type": "hold.user_action", "action": "end_call"})

    # Privacy: audit log must never contain transcripts or raw PCM
    entries = audit.list_entries_sync(limit=50, session_id="real-live-wav")
    assert len(entries) >= 3
    serialized = str(entries).lower()
    assert "courier" not in serialized or "courier_cash" in serialized
    assert "transcript" not in serialized
    assert "wrong-word" not in serialized
