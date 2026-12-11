"""RealRiskEngine: bounded-queue inference worker, 3s/1.5s windowing, Quick Check, Scenario Mode (SP)."""

from __future__ import annotations

import asyncio
import io
import logging
import time
import uuid
import wave
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import Any

import numpy as np
from scipy.signal import resample_poly

from app.risk.audit_log import SQLiteAuditLog, audit_log as default_audit_log
from app.risk.fusion import FusionEngine
from app.risk.lanes.audio import (
    BYTES_PER_SAMPLE,
    HOP_BYTES,
    SAMPLE_RATE,
    WINDOW_BYTES,
    AudioLane,
)
from app.risk.lanes.context import ContextLane
from app.risk.lanes.conversation import ConversationLane
from app.risk.scenarios.catalog import load_scenario
from app.risk.taxonomy_loader import load_taxonomy
from app.shared.event_bus import EventBus, event_bus
from app.shared.interfaces import (
    CodewordResult,
    LaneScore,
    QuickCheckAnswers,
    RiskLevel,
    RiskUpdate,
    SessionMeta,
    SessionSummary,
    SystemModeEvent,
    TranscriptPartial,
)

logger = logging.getLogger("trustvoice.risk.engine")

MAX_WINDOW_QUEUE = 1
SPOOF_DISABLE_LATENCY_MS = 1200.0
WHISPER_BASE_LATENCY_MS = 1500.0


@dataclass
class _AudioWindowJob:
    session_id: str
    pcm16: bytes
    t_ms: int
    audio_enabled: bool = True
    done_event: asyncio.Event | None = None


@dataclass
class _SessionState:
    session_id: str
    mode: str
    meta: SessionMeta
    audio_enabled: bool = True
    pcm_buffer: bytearray = field(default_factory=bytearray)
    total_bytes_received: int = 0
    cumulative_cues: dict[str, float] = field(default_factory=dict)
    explicit_context_flags: list[str] | None = None
    last_audio_lane: LaneScore = field(default_factory=lambda: LaneScore(score=0.0, reliability=0.0))
    codeword_result: CodewordResult | None = None
    last_update: RiskUpdate | None = None
    last_level: RiskLevel | None = None
    scenario_task: asyncio.Task[None] | None = None
    pending_windows: int = 0
    closed: bool = False


def decode_wav_to_pcm16_16k(wav_bytes: bytes) -> tuple[bytes, int]:
    """Decode WAV bytes into 16 kHz mono PCM16 bytes; return (pcm16_bytes, duration_ms)."""
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        framerate = wf.getframerate()
        nframes = wf.getnframes()
        raw = wf.readframes(nframes)

    if sampwidth == 2:
        arr = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
    elif sampwidth == 1:
        arr = (np.frombuffer(raw, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    elif sampwidth == 4:
        arr = np.frombuffer(raw, dtype="<i4").astype(np.float32) / 2147483648.0
    else:
        raise ValueError(f"Unsupported WAV sample width: {sampwidth} bytes")

    if channels > 1:
        arr = arr.reshape(-1, channels).mean(axis=1)

    if framerate != SAMPLE_RATE and arr.size > 0:
        from math import gcd

        g = gcd(framerate, SAMPLE_RATE)
        up = SAMPLE_RATE // g
        down = framerate // g
        arr = resample_poly(arr, up, down).astype(np.float32)

    arr = np.clip(arr, -1.0, 1.0)
    pcm16 = (arr * 32767.0).astype("<i2").tobytes()
    duration_ms = int(round((len(pcm16) / BYTES_PER_SAMPLE / SAMPLE_RATE) * 1000.0))
    return pcm16, duration_ms


class RealRiskEngine:
    """Real multi-lane RiskEngine implementing `app.shared.interfaces.RiskEngine`."""

    def __init__(
        self,
        bus: EventBus | None = event_bus,
        audit: SQLiteAuditLog | None = None,
        audio_lane: AudioLane | None = None,
        conversation_lane: ConversationLane | None = None,
        context_lane: ContextLane | None = None,
        fusion_engine: FusionEngine | None = None,
        max_queue_size: int = MAX_WINDOW_QUEUE,
        scenario_step_delay_s: float = 0.6,
        spoof_disable_latency_ms: float = SPOOF_DISABLE_LATENCY_MS,
        whisper_base_latency_ms: float = WHISPER_BASE_LATENCY_MS,
    ) -> None:
        self._bus = bus
        self._audit = audit or default_audit_log
        self._audio = audio_lane or AudioLane()
        self._conversation = conversation_lane or ConversationLane()
        self._context = context_lane or ContextLane()
        self._fusion = fusion_engine or FusionEngine()
        self._taxonomy = load_taxonomy()

        self._sessions: dict[str, _SessionState] = {}
        self._max_queue_size = max_queue_size
        self._scenario_step_delay_s = scenario_step_delay_s
        self._spoof_disable_latency_ms = spoof_disable_latency_ms
        self._whisper_base_latency_ms = whisper_base_latency_ms
        self._spoof_latency_disabled = False
        self._whisper_latency_degraded = False
        self._window_queue: asyncio.Queue[_AudioWindowJob] | None = None
        self._worker_task: asyncio.Task[None] | None = None
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="risk-infer")
        self._dropped_windows = 0

    def _ensure_worker(self) -> asyncio.Queue[_AudioWindowJob]:
        if self._window_queue is None:
            self._window_queue = asyncio.Queue(maxsize=self._max_queue_size)
        if self._worker_task is None or self._worker_task.done():
            self._worker_task = asyncio.create_task(self._inference_worker(), name="risk-inference-worker")
        return self._window_queue

    async def shutdown(self) -> None:
        """Stop the dedicated inference worker cleanly."""
        if self._worker_task is not None and not self._worker_task.done():
            self._worker_task.cancel()
            try:
                await self._worker_task
            except asyncio.CancelledError:
                pass
        self._executor.shutdown(wait=False)

    async def start_session(self, session_id: str, mode: str, meta: SessionMeta) -> None:
        """Initialize session state, emit baseline risk update, and start scenario runner if needed."""
        self._ensure_worker()
        state = _SessionState(session_id=session_id, mode=mode, meta=meta)
        self._sessions[session_id] = state

        # Initial context-only assessment at t=0
        ctx_lane, ctx_flags, _ = self._context.analyze(session_id, meta, active_cues=set())
        conv_lane = self._conversation.score_cues({}, has_input=False)
        update = self._build_and_store_update(
            state=state,
            t_ms=0,
            audio_lane=LaneScore(score=0.0, reliability=0.0),
            conv_lane=conv_lane,
            ctx_lane=ctx_lane,
            ctx_flags=ctx_flags,
        )
        await self._emit_update(state, update, event_name="session.started")

        if mode == "scenario" and meta.scenario_id:
            state.scenario_task = asyncio.create_task(
                self._run_scenario_background(session_id, meta.scenario_id),
                name=f"scenario-{session_id}",
            )

    async def _run_scenario_background(self, session_id: str, scenario_id: str) -> None:
        try:
            scenario = load_scenario(scenario_id)
        except FileNotFoundError:
            logger.warning("Unknown scenario_id=%s for session=%s", scenario_id, session_id)
            return

        state = self._sessions.get(session_id)
        if state is not None:
            sc_meta = scenario.get("meta", {})
            if state.meta.caller_number is None and sc_meta.get("caller_number"):
                state.meta = SessionMeta(
                    caller_number=sc_meta.get("caller_number"),
                    local_time=state.meta.local_time or sc_meta.get("local_time"),
                    lang=state.meta.lang or sc_meta.get("lang", "en"),
                    scenario_id=scenario_id,
                )

        for turn in scenario.get("turns", []):
            state = self._sessions.get(session_id)
            if state is None or state.closed:
                return
            await asyncio.sleep(self._scenario_step_delay_s)
            state = self._sessions.get(session_id)
            if state is None or state.closed:
                return
            await self.ingest_transcript_turn(
                session_id=session_id,
                text=str(turn["text"]),
                t_ms=int(turn["t_ms"]),
                lang=state.meta.lang,
            )

    async def ingest_audio(self, session_id: str, pcm16: bytes, t_ms: int) -> None:
        """Buffer incoming PCM16 audio and enqueue 3s windows with 1.5s hop onto bounded queue."""
        state = self._sessions.get(session_id)
        if state is None:
            # Allow seamless ingestion even if caller didn't pre-call start_session
            state = _SessionState(session_id=session_id, mode="live", meta=SessionMeta())
            self._sessions[session_id] = state
        if state.closed or not pcm16:
            return

        # Cancel background scenario text feeder if real audio streams in
        if state.scenario_task is not None and not state.scenario_task.done():
            state.scenario_task.cancel()

        state.pcm_buffer.extend(pcm16)
        state.total_bytes_received += len(pcm16)

        queue = self._ensure_worker()
        while len(state.pcm_buffer) >= WINDOW_BYTES:
            window = bytes(state.pcm_buffer[:WINDOW_BYTES])
            del state.pcm_buffer[:HOP_BYTES]
            # Approximate window end timestamp from stream position or passed t_ms
            stream_t_ms = int(round((state.total_bytes_received / BYTES_PER_SAMPLE / SAMPLE_RATE) * 1000.0))
            win_t_ms = max(t_ms, stream_t_ms)
            self._enqueue_window(
                queue,
                _AudioWindowJob(
                    session_id=session_id,
                    pcm16=window,
                    t_ms=win_t_ms,
                    audio_enabled=state.audio_enabled,
                ),
                state,
            )

    def _enqueue_window(
        self,
        queue: asyncio.Queue[_AudioWindowJob],
        job: _AudioWindowJob,
        state: _SessionState,
    ) -> None:
        if queue.full():
            try:
                dropped = queue.get_nowait()
                dropped_state = self._sessions.get(dropped.session_id)
                if dropped_state is not None and dropped_state.pending_windows > 0:
                    dropped_state.pending_windows -= 1
                if dropped.done_event is not None:
                    dropped.done_event.set()
                queue.task_done()
                self._dropped_windows += 1
                logger.warning("Bounded window queue full; dropped oldest window (total_dropped=%d).", self._dropped_windows)
            except asyncio.QueueEmpty:
                pass
        queue.put_nowait(job)
        state.pending_windows += 1

    async def _inference_worker(self) -> None:
        assert self._window_queue is not None
        loop = asyncio.get_running_loop()
        while True:
            job = await self._window_queue.get()
            try:
                state = self._sessions.get(job.session_id)
                if state is not None and not state.closed:
                    result = await loop.run_in_executor(
                        self._executor,
                        self._process_window_sync,
                        job.pcm16,
                        state.meta.lang,
                        job.audio_enabled,
                    )
                    await self._apply_window_result(state, job.t_ms, result)
                    await self._apply_latency_degradation(state, float(result.get("latency_ms", 0.0)))
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.exception("Inference worker error for session=%s: %s", job.session_id, exc)
            finally:
                state = self._sessions.get(job.session_id)
                if state is not None and state.pending_windows > 0:
                    state.pending_windows -= 1
                if job.done_event is not None:
                    job.done_event.set()
                self._window_queue.task_done()

    def _process_window_sync(
        self,
        pcm16: bytes,
        lang: str,
        audio_enabled: bool,
    ) -> dict[str, Any]:
        """Execute Silero VAD -> faster-whisper INT8 -> optional spoof model on worker thread."""
        t0 = time.perf_counter()
        has_speech, speech_ratio = self._audio.detect_speech(pcm16)
        transcript = ""
        detected_lang = lang
        audio_lane = LaneScore(score=0.0, reliability=0.0)
        if has_speech:
            transcript, detected_lang = self._audio.transcribe(pcm16, lang=lang)
            audio_lane = self._audio.score_spoof(pcm16, audio_enabled=audio_enabled)
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "has_speech": has_speech,
            "speech_ratio": speech_ratio,
            "transcript": transcript,
            "lang": detected_lang,
            "audio_lane": audio_lane,
            "latency_ms": latency_ms,
        }

    async def _apply_latency_degradation(
        self,
        state: _SessionState,
        latency_ms: float,
    ) -> list[SystemModeEvent]:
        """Degrade spoof (>1.2s) and Whisper small->base (>1.5s) and emit system.mode events."""
        emitted: list[SystemModeEvent] = []
        if latency_ms > self._spoof_disable_latency_ms and not self._spoof_latency_disabled:
            self._spoof_latency_disabled = True
            self._audio.disable_spoof(reason="latency")
            evt = SystemModeEvent(
                fallback="audio_spoof_disabled",
                reason=(
                    f"Window latency {latency_ms:.0f}ms exceeded {self._spoof_disable_latency_ms:.0f}ms; "
                    "disabled audio spoof inference (reliability=0.0)."
                ),
            )
            if self._bus is not None:
                await self._bus.publish(state.session_id, evt)
            await self._audit.append(
                state.session_id,
                "system.mode",
                {
                    "fallback": evt.fallback,
                    "latency_ms": latency_ms,
                    "threshold_ms": self._spoof_disable_latency_ms,
                },
            )
            emitted.append(evt)
            logger.warning("Latency controller disabled spoof inference at %.1f ms.", latency_ms)

        if (
            latency_ms > self._whisper_base_latency_ms
            and not self._whisper_latency_degraded
            and self._audio.whisper_model_size != "base"
        ):
            self._whisper_latency_degraded = True
            loop = asyncio.get_running_loop()
            switched = await loop.run_in_executor(self._executor, self._audio.switch_whisper_model, "base")
            evt = SystemModeEvent(
                fallback="whisper_base",
                reason=(
                    f"Window latency {latency_ms:.0f}ms exceeded {self._whisper_base_latency_ms:.0f}ms; "
                    f"switched Whisper ASR to base (switched={switched})."
                ),
            )
            if self._bus is not None:
                await self._bus.publish(state.session_id, evt)
            await self._audit.append(
                state.session_id,
                "system.mode",
                {
                    "fallback": evt.fallback,
                    "latency_ms": latency_ms,
                    "threshold_ms": self._whisper_base_latency_ms,
                    "switched": switched,
                },
            )
            emitted.append(evt)
            logger.warning("Latency controller switched Whisper to base at %.1f ms.", latency_ms)

        return emitted

    async def _apply_window_result(
        self,
        state: _SessionState,
        t_ms: int,
        result: dict[str, Any],
    ) -> RiskUpdate | None:
        transcript = str(result.get("transcript", "")).strip()
        detected_lang = result.get("lang", state.meta.lang)
        if detected_lang not in {"en", "hi", "mr"}:
            detected_lang = state.meta.lang

        if transcript and self._bus is not None:
            await self._bus.publish(
                state.session_id,
                TranscriptPartial(t_ms=t_ms, text=transcript, lang=detected_lang),
            )

        audio_lane: LaneScore = result["audio_lane"]
        state.last_audio_lane = audio_lane
        conv_lane, merged_cues = self._conversation.analyze_text(
            transcript,
            cumulative_cues=state.cumulative_cues,
        )
        state.cumulative_cues = merged_cues

        ctx_lane, ctx_flags, _ = self._context.analyze(
            state.session_id,
            state.meta,
            active_cues=set(state.cumulative_cues.keys()),
            explicit_flags=state.explicit_context_flags,
        )
        update = self._build_and_store_update(
            state=state,
            t_ms=t_ms,
            audio_lane=audio_lane,
            conv_lane=conv_lane,
            ctx_lane=ctx_lane,
            ctx_flags=ctx_flags,
        )
        await self._emit_update(state, update, event_name="risk.window_evaluated")
        return update

    async def ingest_transcript_turn(
        self,
        session_id: str,
        text: str,
        t_ms: int,
        lang: str = "en",
        audio_lane: LaneScore | None = None,
    ) -> RiskUpdate:
        """Process a text turn (for Scenario Mode & text evaluation) through Conversation+Context+Fusion."""
        state = self._sessions.get(session_id)
        if state is None:
            state = _SessionState(session_id=session_id, mode="scenario", meta=SessionMeta(lang=lang))  # type: ignore[arg-type]
            self._sessions[session_id] = state

        if text.strip() and self._bus is not None:
            norm_lang = lang if lang in {"en", "hi", "mr"} else "en"
            await self._bus.publish(
                session_id,
                TranscriptPartial(t_ms=t_ms, text=text, lang=norm_lang),  # type: ignore[arg-type]
            )

        conv_lane, merged_cues = self._conversation.analyze_text(
            text,
            cumulative_cues=state.cumulative_cues,
        )
        state.cumulative_cues = merged_cues
        ctx_lane, ctx_flags, _ = self._context.analyze(
            session_id,
            state.meta,
            active_cues=set(state.cumulative_cues.keys()),
            explicit_flags=state.explicit_context_flags,
        )
        effective_audio = audio_lane or state.last_audio_lane
        update = self._build_and_store_update(
            state=state,
            t_ms=t_ms,
            audio_lane=effective_audio,
            conv_lane=conv_lane,
            ctx_lane=ctx_lane,
            ctx_flags=ctx_flags,
        )
        await self._emit_update(state, update, event_name="risk.turn_evaluated")
        return update

    async def ingest_quick_check(self, session_id: str, answers: QuickCheckAnswers) -> None:
        """Map 4-tap Quick Check answers via frozen taxonomy and run through the same fusion engine."""
        state = self._sessions.get(session_id)
        if state is None:
            state = _SessionState(session_id=session_id, mode="quick", meta=SessionMeta())
            self._sessions[session_id] = state

        qc_cfg = self._taxonomy["quick_check"]
        cue_names: list[str] = []

        who_entry = qc_cfg["who"].get(answers.who, {})
        cue_names.extend(who_entry.get("cues", []))

        ask_entry = qc_cfg["ask"].get(answers.ask, {})
        cue_names.extend(ask_entry.get("cues", []))

        behaviours = answers.behaviour if isinstance(answers.behaviour, list) else [answers.behaviour]
        for beh in behaviours:
            beh_entry = qc_cfg["behaviour"].get(beh, {})
            cue_names.extend(beh_entry.get("cues", []))

        for cue in cue_names:
            state.cumulative_cues[cue] = max(state.cumulative_cues.get(cue, 0.0), 1.0)

        origin_entry = qc_cfg["origin"].get(answers.origin, {})
        explicit_flags = list(origin_entry.get("context", []))
        state.explicit_context_flags = explicit_flags

        conv_lane = self._conversation.score_cues(
            state.cumulative_cues,
            has_input=True,
            reliability_override=0.90,
        )
        ctx_lane, ctx_flags, _ = self._context.analyze(
            session_id,
            state.meta,
            active_cues=set(state.cumulative_cues.keys()),
            explicit_flags=explicit_flags,
        )
        update = self._build_and_store_update(
            state=state,
            t_ms=state.last_update.t_ms if state.last_update else 0,
            audio_lane=state.last_audio_lane,
            conv_lane=conv_lane,
            ctx_lane=ctx_lane,
            ctx_flags=ctx_flags,
        )
        await self._emit_update(state, update, event_name="risk.quick_check")

    async def apply_codeword_result(self, session_id: str, result: str) -> None:
        """Apply Trusted Circle / caller codeword verification outcome without storing plain codeword."""
        state = self._sessions.get(session_id)
        if state is None:
            state = _SessionState(session_id=session_id, mode="live", meta=SessionMeta())
            self._sessions[session_id] = state

        if result not in {"match", "mismatch", "refused"}:
            return

        state.codeword_result = result  # type: ignore[assignment]
        if result == "match":
            await self._audit.append(
                session_id,
                "risk.codeword_matched",
                {"result": "match", "level": state.last_update.level if state.last_update else "low"},
            )
            return

        conv_lane = self._conversation.score_cues(state.cumulative_cues, has_input=bool(state.cumulative_cues))
        ctx_lane, ctx_flags, _ = self._context.analyze(
            session_id,
            state.meta,
            active_cues=set(state.cumulative_cues.keys()),
            explicit_flags=state.explicit_context_flags,
        )
        update = self._build_and_store_update(
            state=state,
            t_ms=state.last_update.t_ms if state.last_update else 0,
            audio_lane=state.last_audio_lane,
            conv_lane=conv_lane,
            ctx_lane=ctx_lane,
            ctx_flags=ctx_flags,
        )
        await self._emit_update(state, update, event_name="risk.codeword_escalated")

    async def end_session(self, session_id: str) -> SessionSummary:
        """Flush any remaining speech tail, finalize session, clear raw buffers, and return SessionSummary."""
        state = self._sessions.get(session_id)
        if state is None:
            return SessionSummary(
                session_id=session_id,
                final_level="low",
                final_score=0.0,
                confidence=0.0,
            )

        if state.scenario_task is not None and not state.scenario_task.done():
            state.scenario_task.cancel()

        # Flush remaining buffered speech >= 0.5s before closing
        min_tail_bytes = int(0.5 * SAMPLE_RATE * BYTES_PER_SAMPLE)
        if len(state.pcm_buffer) >= min_tail_bytes and not state.closed:
            tail = bytes(state.pcm_buffer)
            state.pcm_buffer.clear()
            done_evt = asyncio.Event()
            queue = self._ensure_worker()
            stream_t_ms = int(round((state.total_bytes_received / BYTES_PER_SAMPLE / SAMPLE_RATE) * 1000.0))
            self._enqueue_window(
                queue,
                _AudioWindowJob(
                    session_id=session_id,
                    pcm16=tail,
                    t_ms=stream_t_ms,
                    audio_enabled=state.audio_enabled,
                    done_event=done_evt,
                ),
                state,
            )
            try:
                await asyncio.wait_for(done_evt.wait(), timeout=10.0)
            except asyncio.TimeoutError:
                logger.warning("Timed out waiting for final tail window on session=%s", session_id)

        state.closed = True
        state.pcm_buffer.clear()
        last = state.last_update
        self._sessions.pop(session_id, None)

        if last is None:
            summary = SessionSummary(
                session_id=session_id,
                final_level="low",
                final_score=0.0,
                confidence=0.0,
            )
        else:
            summary = SessionSummary(
                session_id=session_id,
                final_level=last.level,
                final_score=last.score,
                confidence=last.confidence,
                reasons=last.reasons,
                stage=last.stage,
            )

        await self._audit.append(
            session_id,
            "session.ended",
            {
                "final_level": summary.final_level,
                "final_score": summary.final_score,
                "confidence": summary.confidence,
                "stage": summary.stage.model_dump(),
            },
        )
        return summary

    def _build_and_store_update(
        self,
        state: _SessionState,
        t_ms: int,
        audio_lane: LaneScore,
        conv_lane: LaneScore,
        ctx_lane: LaneScore,
        ctx_flags: list[str],
    ) -> RiskUpdate:
        level, score, confidence, lanes, reasons, stage, hold_rec = self._fusion.fuse(
            audio=audio_lane,
            conversation=conv_lane,
            context=ctx_lane,
            detected_cues=state.cumulative_cues,
            context_flags=ctx_flags,
            codeword_result=state.codeword_result,
        )
        update = RiskUpdate(
            session_id=state.session_id,
            t_ms=t_ms,
            level=level,
            score=score,
            confidence=confidence,
            lanes=lanes,
            reasons=reasons,
            stage=stage,
            hold_recommended=hold_rec,
        )
        state.last_update = update
        return update

    async def _emit_update(self, state: _SessionState, update: RiskUpdate, event_name: str) -> None:
        if self._bus is not None:
            await self._bus.publish(state.session_id, update)

        level_changed = state.last_level != update.level
        state.last_level = update.level
        audit_event = "risk.level_changed" if level_changed and event_name != "session.started" else event_name

        await self._audit.append(
            state.session_id,
            audit_event,
            {
                "t_ms": update.t_ms,
                "level": update.level,
                "score": update.score,
                "confidence": update.confidence,
                "lanes": update.lanes.model_dump(),
                "reason_codes": [r.code for r in update.reasons],
                "stage": update.stage.model_dump(),
                "hold_recommended": update.hold_recommended,
            },
        )

    async def analyze_wav_bytes(
        self,
        wav_bytes: bytes,
        meta: SessionMeta | None = None,
        audio_enabled: bool = True,
        session_id: str | None = None,
    ) -> dict[str, Any]:
        """Analyze an uploaded WAV file synchronously in 3s/1.5s windows through the real engine."""
        t_start = time.perf_counter()
        sid = session_id or f"lab-{uuid.uuid4().hex[:8]}"
        session_meta = meta or SessionMeta()
        pcm16, duration_ms = decode_wav_to_pcm16_16k(wav_bytes)

        state = _SessionState(
            session_id=sid,
            mode="live",
            meta=session_meta,
            audio_enabled=audio_enabled,
        )
        self._sessions[sid] = state

        # Slice into 3s windows with 1.5s hop; include final tail if audio < 3s or tail >= 0.5s
        windows: list[tuple[int, bytes]] = []
        offset = 0
        total_bytes = len(pcm16)
        while offset + WINDOW_BYTES <= total_bytes:
            win = pcm16[offset : offset + WINDOW_BYTES]
            win_t_ms = int(round(((offset + WINDOW_BYTES) / BYTES_PER_SAMPLE / SAMPLE_RATE) * 1000.0))
            windows.append((win_t_ms, win))
            offset += HOP_BYTES

        min_tail = int(0.5 * SAMPLE_RATE * BYTES_PER_SAMPLE)
        if not windows and total_bytes > 0:
            windows.append((duration_ms, pcm16))
        elif offset < total_bytes and (total_bytes - offset) >= min_tail:
            windows.append((duration_ms, pcm16[offset:]))

        timeline: list[dict[str, Any]] = []
        transcripts: list[dict[str, Any]] = []
        system_modes: list[dict[str, Any]] = []
        first_alert_t_ms: int | None = None
        time_to_first_alert_ms: float | None = None
        loop = asyncio.get_running_loop()

        for win_t_ms, win_bytes in windows:
            res = await loop.run_in_executor(
                self._executor,
                self._process_window_sync,
                win_bytes,
                session_meta.lang,
                audio_enabled,
            )
            update = await self._apply_window_result(state, win_t_ms, res)
            degraded = await self._apply_latency_degradation(state, float(res.get("latency_ms", 0.0)))
            for evt in degraded:
                system_modes.append(evt.model_dump())
            if res.get("transcript"):
                transcripts.append(
                    {
                        "t_ms": win_t_ms,
                        "text": res["transcript"],
                        "lang": res["lang"],
                    }
                )
            if update is not None:
                if first_alert_t_ms is None and update.level in {"high", "critical"}:
                    first_alert_t_ms = update.t_ms
                    time_to_first_alert_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
                timeline.append(
                    {
                        **update.model_dump(),
                        "has_speech": res["has_speech"],
                        "speech_ratio": res["speech_ratio"],
                        "latency_ms": res["latency_ms"],
                    }
                )

        # Ensure at least baseline context update if WAV was silent/empty
        if state.last_update is None:
            ctx_lane, ctx_flags, _ = self._context.analyze(sid, session_meta, active_cues=set())
            conv_lane = self._conversation.score_cues({}, has_input=False)
            update = self._build_and_store_update(
                state=state,
                t_ms=duration_ms,
                audio_lane=LaneScore(score=0.0, reliability=0.0),
                conv_lane=conv_lane,
                ctx_lane=ctx_lane,
                ctx_flags=ctx_flags,
            )
            await self._emit_update(state, update, event_name="risk.window_evaluated")
            timeline.append({**update.model_dump(), "has_speech": False, "speech_ratio": 0.0, "latency_ms": 0.0})

        summary = await self.end_session(sid)
        total_latency_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
        return {
            "session_id": sid,
            "duration_ms": duration_ms,
            "window_count": len(windows),
            "audio_enabled": audio_enabled,
            "model_status": self._audio.status,
            "system_modes": system_modes,
            "first_alert_t_ms": first_alert_t_ms,
            "time_to_first_alert_ms": time_to_first_alert_ms,
            "total_latency_ms": total_latency_ms,
            "summary": summary.model_dump(),
            "final_update": timeline[-1],
            "timeline": timeline,
            "transcripts": transcripts,
        }

    async def run_scenario(
        self,
        scenario_id: str,
        audio_enabled: bool = False,
        session_id: str | None = None,
    ) -> dict[str, Any]:
        """Run an offline scenario through the real RiskEngine and return the full progression."""
        t_start = time.perf_counter()
        scenario = load_scenario(scenario_id)
        meta_raw = scenario.get("meta", {})
        meta = SessionMeta(
            caller_number=meta_raw.get("caller_number"),
            local_time=meta_raw.get("local_time"),
            lang=meta_raw.get("lang", "en"),
            scenario_id=scenario_id,
        )
        sid = session_id or f"scenario-{scenario_id}-{uuid.uuid4().hex[:6]}"
        state = _SessionState(
            session_id=sid,
            mode="scenario",
            meta=meta,
            audio_enabled=audio_enabled,
        )
        self._sessions[sid] = state

        timeline: list[dict[str, Any]] = []
        transcripts: list[dict[str, Any]] = []
        for turn in scenario.get("turns", []):
            t_ms = int(turn["t_ms"])
            text = str(turn["text"])
            update = await self.ingest_transcript_turn(
                session_id=sid,
                text=text,
                t_ms=t_ms,
                lang=meta.lang,
            )
            transcripts.append({"t_ms": t_ms, "text": text, "lang": meta.lang})
            timeline.append(update.model_dump())

        summary = await self.end_session(sid)
        total_latency_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
        return {
            "session_id": sid,
            "scenario_id": scenario_id,
            "title": scenario.get("title", scenario_id),
            "category": scenario.get("category", "scam"),
            "total_latency_ms": total_latency_ms,
            "summary": summary.model_dump(),
            "final_update": timeline[-1] if timeline else None,
            "timeline": timeline,
            "transcripts": transcripts,
        }


risk_engine = RealRiskEngine()
