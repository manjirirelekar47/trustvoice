"""Tests for queue=1 stale-window dropping, latency controller, session isolation, spoof fallback, and contracts (SP)."""

from __future__ import annotations

import asyncio
import json
import threading
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pytest
from sqlalchemy import create_engine

from app.risk.audit_log import SQLiteAuditLog
from app.risk.engine import MAX_WINDOW_QUEUE, RealRiskEngine
from app.risk.fusion import FusionEngine
from app.risk.lanes.audio import SAMPLE_RATE, WINDOW_BYTES, AudioLane
from app.risk.lexicon.matcher import load_lexicon
from app.risk.taxonomy_loader import load_taxonomy
from app.shared.event_bus import EventBus
from app.shared.interfaces import LaneScore, SessionMeta, SystemModeEvent

REPO_ROOT = Path(__file__).resolve().parents[4]


def _make_tone_pcm16(seconds: float = 3.0, freq: float = 440.0) -> bytes:
    t = np.linspace(0.0, seconds, int(SAMPLE_RATE * seconds), endpoint=False, dtype=np.float32)
    wave_arr = 0.25 * np.sin(2.0 * np.pi * freq * t)
    return (wave_arr * 32767.0).astype("<i2").tobytes()


@pytest.mark.asyncio
async def test_window_queue_capacity_one_drops_stale_windows(tmp_path: Path) -> None:
    assert MAX_WINDOW_QUEUE == 1

    db_path = tmp_path / "queue_test.db"
    eng = create_engine(f"sqlite:///{db_path.as_posix()}", connect_args={"check_same_thread": False})
    try:
        audit = SQLiteAuditLog(db_engine=eng, bus=None)
        engine = RealRiskEngine(bus=None, audit=audit)
        assert engine._max_queue_size == 1

        first_started = threading.Event()
        release_first = threading.Event()
        processed_t_ms: list[int] = []

        def fake_process(pcm16: bytes, lang: str, audio_enabled: bool) -> dict:
            marker = int.from_bytes(pcm16[:4], "little")
            processed_t_ms.append(marker)
            if len(processed_t_ms) == 1:
                first_started.set()
                release_first.wait(timeout=5.0)
            return {
                "has_speech": False,
                "speech_ratio": 0.0,
                "transcript": "",
                "lang": lang,
                "audio_lane": LaneScore(score=0.0, reliability=0.0),
                "latency_ms": 5.0,
            }

        engine._process_window_sync = fake_process  # type: ignore[method-assign]
        await engine.start_session("q-sess", "live", SessionMeta())

        # Helper to craft distinct 3s windows (marker in first 4 bytes)
        def tagged_window(tag: int) -> bytes:
            return tag.to_bytes(4, "little") + b"\x00" * (WINDOW_BYTES - 4)

        # Window 1 enters worker immediately; yield to event loop so worker schedules it
        await engine.ingest_audio("q-sess", tagged_window(1), 3000)
        for _ in range(100):
            if first_started.is_set():
                break
            await asyncio.sleep(0.02)
        assert first_started.is_set()

        # Enqueue windows 2, 3, 4, 5 while worker is blocked on window 1.
        # Queue capacity is 1, so windows 2, 3, 4 must be dropped as stale, leaving only 5.
        queue = engine._window_queue
        assert queue is not None
        for idx in (2, 3, 4, 5):
            # Feed via _enqueue_window directly to avoid hop buffering overlap
            from app.risk.engine import _AudioWindowJob

            state = engine._sessions["q-sess"]
            engine._enqueue_window(
                queue,
                _AudioWindowJob(session_id="q-sess", pcm16=tagged_window(idx), t_ms=idx * 1500),
                state,
            )
            assert queue.qsize() == 1

        assert engine._dropped_windows == 3

        release_first.set()
        await queue.join()
        assert processed_t_ms == [1, 5]
        await engine.end_session("q-sess")
        await engine.shutdown()
    finally:
        eng.dispose()


@pytest.mark.asyncio
async def test_latency_degradation_controller_spoof_and_whisper_base(tmp_path: Path) -> None:
    db_path = tmp_path / "latency_test.db"
    eng = create_engine(f"sqlite:///{db_path.as_posix()}", connect_args={"check_same_thread": False})
    try:
        audit = SQLiteAuditLog(db_engine=eng, bus=None)
        bus = EventBus()
        audio = AudioLane(whisper_model_size="small", spoof_onnx_path="nonexistent.onnx")
        engine = RealRiskEngine(bus=bus, audit=audit, audio_lane=audio)

        switched_models: list[str] = []
        with patch.object(audio, "switch_whisper_model", side_effect=lambda sz: switched_models.append(sz) or True):
            await engine.start_session("lat-1", "live", SessionMeta())
            state = engine._sessions["lat-1"]

            async with bus.subscription("lat-1") as queue:
                # 1. Latency = 1300ms (> 1.2s, <= 1.5s): disable spoof ONLY, keep Whisper small
                emitted_1 = await engine._apply_latency_degradation(state, 1300.0)
                assert len(emitted_1) == 1
                assert isinstance(emitted_1[0], SystemModeEvent)
                assert emitted_1[0].fallback == "audio_spoof_disabled"
                assert audio.spoof_disabled is True
                assert audio.status["spoof"] == "disabled_latency"
                assert switched_models == []

                # 2. Latency = 1650ms (> 1.5s): switch Whisper to base (spoof already disabled)
                emitted_2 = await engine._apply_latency_degradation(state, 1650.0)
                assert len(emitted_2) == 1
                assert emitted_2[0].fallback == "whisper_base"
                assert switched_models == ["base"]

                # 3. Subsequent slow window should not re-emit duplicate system.mode events
                emitted_3 = await engine._apply_latency_degradation(state, 1800.0)
                assert emitted_3 == []

                events = []
                while not queue.empty():
                    events.append(await queue.get())

            await engine.end_session("lat-1")
            await engine.shutdown()

        mode_events = [e for e in events if e.get("type") == "system.mode"]
        assert [e["fallback"] for e in mode_events] == ["audio_spoof_disabled", "whisper_base"]

        entries = audit.list_entries_sync(limit=20, session_id="lat-1")
        audit_modes = [e for e in entries if e["event"] == "system.mode"]
        assert len(audit_modes) == 2
        verify = await audit.verify()
        assert verify.valid is True
    finally:
        eng.dispose()


@pytest.mark.asyncio
async def test_session_isolation_interleaved_sessions(tmp_path: Path) -> None:
    db_path = tmp_path / "isolation_test.db"
    eng = create_engine(f"sqlite:///{db_path.as_posix()}", connect_args={"check_same_thread": False})
    try:
        audit = SQLiteAuditLog(db_engine=eng, bus=None)
        bus = EventBus()
        engine = RealRiskEngine(bus=bus, audit=audit)

        async with bus.subscription("sess-scam") as q_scam, bus.subscription("sess-gen") as q_gen:
            await engine.start_session(
                "sess-scam",
                "live",
                SessionMeta(caller_number="+919876501001", local_time="2026-12-11T23:10:00+05:30", lang="en"),
            )
            await engine.start_session(
                "sess-gen",
                "live",
                SessionMeta(caller_number="+919820011223", local_time="2026-12-11T15:00:00+05:30", lang="en"),
            )

            await engine.ingest_transcript_turn(
                "sess-scam",
                "Inspector calling from Cyber Crime Branch, digital arrest warrant is active.",
                t_ms=3000,
            )
            await engine.ingest_transcript_turn(
                "sess-gen",
                "Hi Ma, it is Aarav. I reached home safely and brought the groceries.",
                t_ms=3000,
            )
            await engine.ingest_transcript_turn(
                "sess-scam",
                "Do not inform your family and transfer Rs 50000 to safe custody account now.",
                t_ms=6000,
            )
            await engine.ingest_transcript_turn(
                "sess-gen",
                "No money or OTP is needed, talk to you at dinner.",
                t_ms=6000,
            )

            sum_scam = await engine.end_session("sess-scam")
            sum_gen = await engine.end_session("sess-gen")

            gen_events = []
            while not q_gen.empty():
                gen_events.append(await q_gen.get())

            scam_events = []
            while not q_scam.empty():
                scam_events.append(await q_scam.get())

        await engine.shutdown()

        assert sum_scam.final_level == "critical"
        assert sum_scam.stage.script == "digital_arrest"
        assert sum_gen.final_level == "low"
        assert sum_gen.final_score == 0.0
        assert sum_gen.reasons == []
        assert sum_gen.stage.script is None
        assert all(
            e.get("session_id") in {None, "sess-gen"}
            for e in gen_events
            if e.get("type") == "risk.update"
        )
        assert not any("Cyber Crime" in str(e) for e in gen_events)
        assert any(e.get("type") == "risk.update" and e.get("level") == "critical" for e in scam_events)
    finally:
        eng.dispose()


def test_spoof_model_and_reliability_zero_fallback() -> None:
    tone = _make_tone_pcm16(3.0)
    silence = b"\x00" * WINDOW_BYTES

    # Explicit missing path must degrade gracefully to reliability=0.0
    fallback_lane = AudioLane(spoof_onnx_path="missing_spoof_model.onnx")
    res_fb = fallback_lane.score_spoof(tone, audio_enabled=True)
    assert res_fb.score == 0.0
    assert res_fb.reliability == 0.0
    assert fallback_lane.status["spoof"] == "unavailable_reliability_zero"

    # If local ONNX model is present in models/, verify real inference + toggle/silence guards
    model_file = REPO_ROOT / "models" / "wav2vec2_spoof.onnx"
    if model_file.is_file():
        real_lane = AudioLane()
        res_real = real_lane.score_spoof(tone, audio_enabled=True)
        assert 0.0 <= res_real.score <= 1.0
        assert res_real.reliability == 0.4
        assert res_real.reliability <= 0.4
        assert real_lane.status["spoof"] == "onnx:wav2vec2_spoof.onnx"

        # Audio toggle off -> reliability=0.0
        res_off = real_lane.score_spoof(tone, audio_enabled=False)
        assert res_off == LaneScore(score=0.0, reliability=0.0)

        # Silence -> reliability=0.0
        res_sil = real_lane.score_spoof(silence, audio_enabled=True)
        assert res_sil == LaneScore(score=0.0, reliability=0.0)

        # Disabled by latency -> reliability=0.0
        real_lane.disable_spoof("latency")
        res_dis = real_lane.score_spoof(tone, audio_enabled=True)
        assert res_dis == LaneScore(score=0.0, reliability=0.0)


def test_frozen_contracts_limited_evidence_and_i18n_keys() -> None:
    taxonomy = load_taxonomy()
    lexicon = load_lexicon()
    assert set(taxonomy["cues"].keys()) == set(lexicon["cues"].keys())

    lab_locale = json.loads(
        (REPO_ROOT / "frontend" / "src" / "locales" / "en" / "lab.json").read_text(encoding="utf-8")
    )
    reason_dict = lab_locale["reason"]
    for cue_cfg in taxonomy["cues"].values():
        key = cue_cfg["text_key"].split(".", 1)[1]
        assert key in reason_dict
    for ctx_cfg in taxonomy["context_reasons"].values():
        key = ctx_cfg["text_key"].split(".", 1)[1]
        assert key in reason_dict
    assert "codeword_mismatch" in reason_dict
    assert "codeword_refused" in reason_dict

    # Limited-evidence labeling threshold: empty inputs -> low level AND confidence < 0.50
    fusion = FusionEngine()
    level, score, conf, _lanes, _reasons, _stage, hold = fusion.fuse(
        audio=LaneScore(score=0.0, reliability=0.0),
        conversation=LaneScore(score=0.0, reliability=0.25),
        context=LaneScore(score=0.0, reliability=0.30),
        detected_cues={},
        context_flags=[],
    )
    assert level == "low"
    assert score < float(taxonomy["fusion"]["thresholds"]["low_max"])
    assert conf < float(taxonomy["fusion"]["confidence_min_for_safe"])
    assert hold is False


def test_setup_models_metadata_validation() -> None:
    from app.risk.setup_models import verify_spoof_metadata

    verify_spoof_metadata(
        {"id2label": {"0": "real", "1": "fake"}},
        {"sampling_rate": 16000, "do_normalize": True},
    )
    with pytest.raises(ValueError):
        verify_spoof_metadata(
            {"id2label": {"0": "fake", "1": "real"}},
            {"sampling_rate": 16000, "do_normalize": True},
        )
    with pytest.raises(ValueError):
        verify_spoof_metadata(
            {"id2label": {"0": "real", "1": "fake"}},
            {"sampling_rate": 8000, "do_normalize": True},
        )
