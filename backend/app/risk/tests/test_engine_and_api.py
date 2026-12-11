"""Integration tests for RealRiskEngine, Quick Check, Scenarios, and Risk REST routers (SP)."""

from __future__ import annotations

import io
import wave
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine

from app.risk.audit_log import SQLiteAuditLog
from app.risk.devserver import app as risk_dev_app
from app.risk.engine import RealRiskEngine
from app.shared.event_bus import EventBus
from app.shared.interfaces import QuickCheckAnswers, RiskEngine, SessionMeta


def _make_silence_wav_bytes(seconds: float = 3.5, sample_rate: int = 16000) -> bytes:
    buf = io.BytesIO()
    samples = np.zeros(int(seconds * sample_rate), dtype="<i2")
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(samples.tobytes())
    return buf.getvalue()


@pytest.mark.asyncio
async def test_real_engine_windowing_quick_check_and_codeword(tmp_path: Path) -> None:
    db_path = tmp_path / "engine_test.db"
    eng = create_engine(f"sqlite:///{db_path.as_posix()}", connect_args={"check_same_thread": False})
    try:
        audit = SQLiteAuditLog(db_engine=eng, bus=None)
        bus = EventBus()
        engine = RealRiskEngine(bus=bus, audit=audit)
        assert isinstance(engine, RiskEngine)

        sid = "test-live-1"
        async with bus.subscription(sid) as queue:
            await engine.start_session(
                sid,
                "live",
                SessionMeta(caller_number="+919876543210", local_time="2026-12-11T22:30:00+05:30"),
            )
            # Stream 3.5s of 100ms PCM16 frames (3200 bytes each) -> triggers a 3s window
            frame = b"\x00" * 3200
            for i in range(35):
                await engine.ingest_audio(sid, frame, (i + 1) * 100)

            if engine._window_queue is not None:
                await engine._window_queue.join()

            # Now test Quick Check ingestion through the same fusion engine
            await engine.ingest_quick_check(
                sid,
                QuickCheckAnswers(
                    who="police-CBI-customs",
                    ask="OTP-PIN",
                    behaviour="secrecy",
                    origin="unknown",
                ),
            )
            # Apply codeword refusal -> must escalate to critical
            await engine.apply_codeword_result(sid, "refused")
            summary = await engine.end_session(sid)

            events = []
            while not queue.empty():
                events.append(await queue.get())

        await engine.shutdown()
        assert summary.final_level == "critical"
        assert summary.final_score >= 0.90
        assert any(e["type"] == "risk.update" and e["level"] == "critical" for e in events)
        verify = await audit.verify()
        assert verify.valid is True
        assert verify.total_rows >= 3
    finally:
        eng.dispose()


@pytest.mark.asyncio
async def test_scenarios_through_real_engine(tmp_path: Path) -> None:
    db_path = tmp_path / "scenario_test.db"
    eng = create_engine(f"sqlite:///{db_path.as_posix()}", connect_args={"check_same_thread": False})
    try:
        audit = SQLiteAuditLog(db_engine=eng, bus=None)
        engine = RealRiskEngine(bus=None, audit=audit)

        da = await engine.run_scenario("digital_arrest")
        assert da["summary"]["final_level"] == "critical"
        assert da["summary"]["stage"]["script"] == "digital_arrest"

        fe = await engine.run_scenario("family_emergency")
        assert fe["summary"]["final_level"] in {"high", "critical"}
        assert fe["summary"]["stage"]["script"] == "family_emergency"

        gu = await engine.run_scenario("genuine_urgent")
        assert gu["summary"]["final_level"] in {"low", "caution"}
        await engine.shutdown()
    finally:
        eng.dispose()


def test_risk_devserver_endpoints(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    db_path = tmp_path / "devserver_test.db"
    eng = create_engine(f"sqlite:///{db_path.as_posix()}", connect_args={"check_same_thread": False})
    test_audit = SQLiteAuditLog(db_engine=eng, bus=None)

    import app.risk.engine as engine_mod
    import app.risk.routers.audit as audit_router_mod

    monkeypatch.setattr(audit_router_mod, "audit_log", test_audit)
    monkeypatch.setattr(engine_mod.risk_engine, "_audit", test_audit)

    try:
        client = TestClient(risk_dev_app)

        assert client.get("/api/risk/health").status_code == 200
        assert client.get("/api/risk/status").status_code == 200

        sc_res = client.get("/api/risk/scenarios")
        assert sc_res.status_code == 200
        ids = {s["id"] for s in sc_res.json()["scenarios"]}
        assert {"digital_arrest", "family_emergency", "genuine_urgent"} <= ids

        run_res = client.post("/api/risk/scenarios/digital_arrest/run?audio_enabled=false")
        assert run_res.status_code == 200
        assert run_res.json()["summary"]["final_level"] == "critical"

        qc_res = client.post(
            "/api/risk/quick-check",
            json={
                "answers": {
                    "who": "bank",
                    "ask": "OTP-PIN",
                    "behaviour": ["urgent", "secrecy"],
                    "origin": "unknown",
                }
            },
        )
        assert qc_res.status_code == 200
        assert qc_res.json()["summary"]["final_level"] in {"high", "critical"}

        wav_bytes = _make_silence_wav_bytes(3.5)
        wav_res = client.post(
            "/api/risk/analyze-wav",
            files={"file": ("silence.wav", wav_bytes, "audio/wav")},
            data={"audio_enabled": "false", "caller_number": "+919820011223"},
        )
        assert wav_res.status_code == 200
        assert wav_res.json()["window_count"] >= 1

        verify_res = client.get("/api/risk/audit/verify")
        assert verify_res.status_code == 200
        assert verify_res.json()["valid"] is True

        eval_res = client.post("/api/risk/eval/run?include_audio=false&save_report=false")
        assert eval_res.status_code == 200
        eval_data = eval_res.json()
        assert eval_data["scam_total"] == 20
        assert eval_data["genuine_total"] == 20
        assert eval_data["detection_rate"] >= 0.90
        assert eval_data["false_alarm_rate"] <= 0.10
    finally:
        eng.dispose()
