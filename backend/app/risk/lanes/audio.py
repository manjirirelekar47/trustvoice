"""Lane A: Silero VAD, faster-whisper INT8 transcription, and AASIST-L/wav2vec2 spoof detection (SP)."""

from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Any

import numpy as np

from app.shared.interfaces import LaneScore

logger = logging.getLogger("trustvoice.risk.audio")

SAMPLE_RATE = 16000
WINDOW_SECONDS = 3.0
HOP_SECONDS = 1.5
BYTES_PER_SAMPLE = 2
WINDOW_BYTES = int(SAMPLE_RATE * WINDOW_SECONDS * BYTES_PER_SAMPLE)  # 96,000 bytes
HOP_BYTES = int(SAMPLE_RATE * HOP_SECONDS * BYTES_PER_SAMPLE)  # 48,000 bytes

# Minimum speech ratio in a 3s window to trigger Whisper transcription
DEFAULT_VAD_THRESHOLD = 0.35
DEFAULT_MIN_SPEECH_RATIO = 0.06
# Speakerphone / telephone channel degrades acoustic spoof cue reliability
SPOOF_MAX_RELIABILITY = 0.4


def pcm16_to_float32(pcm16: bytes) -> np.ndarray:
    """Convert little-endian PCM16 bytes to normalized float32 ndarray in [-1, 1]."""
    if not pcm16:
        return np.zeros(0, dtype=np.float32)
    usable = len(pcm16) - (len(pcm16) % 2)
    if usable <= 0:
        return np.zeros(0, dtype=np.float32)
    samples = np.frombuffer(pcm16[:usable], dtype="<i2").astype(np.float32)
    return samples / 32768.0


class AudioLane:
    """Audio processing lane: Silero VAD + faster-whisper small INT8 + optional spoof model."""

    def __init__(
        self,
        whisper_model_size: str | None = None,
        spoof_onnx_path: str | None = None,
        eager_load: bool = False,
    ) -> None:
        self._whisper_model_size = whisper_model_size or os.environ.get("TV_WHISPER_MODEL", "small")
        self._spoof_onnx_path = spoof_onnx_path or os.environ.get("TV_AUDIO_SPOOF_ONNX", "")

        self._vad_model: Any = None
        self._vad_load_attempted = False
        self._vad_backend = "unloaded"

        self._whisper_model: Any = None
        self._whisper_load_attempted = False
        self._whisper_backend = "unloaded"

        self._spoof_session: Any = None
        self._spoof_load_attempted = False
        self._spoof_backend = "unavailable"
        self._spoof_disabled = False

        if eager_load:
            self._ensure_vad()
            self._ensure_whisper()
            self._ensure_spoof()

    @property
    def whisper_model_size(self) -> str:
        """Return currently configured Whisper model size."""
        return self._whisper_model_size

    @property
    def spoof_disabled(self) -> bool:
        """Return whether spoof inference has been disabled by degradation controller."""
        return self._spoof_disabled

    @property
    def status(self) -> dict[str, str]:
        """Return current loaded backend status for diagnostics."""
        return {
            "vad": self._vad_backend,
            "whisper": self._whisper_backend,
            "spoof": self._spoof_backend,
        }

    def disable_spoof(self, reason: str = "latency") -> None:
        """Disable spoof inference cleanly (e.g., latency degradation above 1.2s)."""
        self._spoof_disabled = True
        self._spoof_backend = f"disabled_{reason}"

    def switch_whisper_model(self, model_size: str) -> bool:
        """Switch faster-whisper model size (e.g., small -> base) for latency degradation."""
        if self._whisper_model_size == model_size and self._whisper_model is not None:
            return False
        prev_size = self._whisper_model_size
        self._whisper_model_size = model_size
        self._whisper_load_attempted = False
        model = self._ensure_whisper()
        if model is None:
            logger.warning("Failed to switch Whisper model from %s to %s.", prev_size, model_size)
            return False
        logger.info("Switched Whisper model from %s to %s.", prev_size, model_size)
        return True

    def _ensure_vad(self) -> Any:
        if self._vad_load_attempted:
            return self._vad_model
        self._vad_load_attempted = True
        try:
            from silero_vad import load_silero_vad

            # ONNX Silero VAD is fast, CPU-friendly, and avoids JIT overhead
            self._vad_model = load_silero_vad(onnx=True)
            self._vad_backend = "silero_vad_onnx"
            logger.info("Loaded Silero VAD (ONNX).")
        except Exception as exc:
            logger.warning("Silero VAD unavailable (%s); falling back to RMS energy VAD.", exc)
            self._vad_model = None
            self._vad_backend = "rms_fallback"
        return self._vad_model

    def _ensure_whisper(self) -> Any:
        if self._whisper_load_attempted:
            return self._whisper_model
        self._whisper_load_attempted = True
        try:
            from faster_whisper import WhisperModel

            threads = min(4, os.cpu_count() or 4)
            try:
                self._whisper_model = WhisperModel(
                    self._whisper_model_size,
                    device="cpu",
                    compute_type="int8",
                    cpu_threads=threads,
                    local_files_only=True,
                )
            except Exception:
                self._whisper_model = WhisperModel(
                    self._whisper_model_size,
                    device="cpu",
                    compute_type="int8",
                    cpu_threads=threads,
                    local_files_only=False,
                )
            self._whisper_backend = f"faster_whisper_{self._whisper_model_size}_int8"
            logger.info("Loaded faster-whisper model=%s compute_type=int8 threads=%d on CPU.", self._whisper_model_size, threads)
        except Exception as exc:
            logger.warning("faster-whisper unavailable (%s); ASR disabled for this process.", exc)
            self._whisper_model = None
            self._whisper_backend = "unavailable"
        return self._whisper_model

    def _ensure_spoof(self) -> Any:
        if self._spoof_load_attempted:
            return self._spoof_session
        self._spoof_load_attempted = True

        candidate_paths: list[Path] = []
        if self._spoof_onnx_path:
            candidate_paths.append(Path(self._spoof_onnx_path))
        else:
            repo_root = Path(__file__).resolve().parents[4]
            candidate_paths.append(repo_root / "models" / "aasist_l.onnx")
            candidate_paths.append(repo_root / "models" / "wav2vec2_spoof.onnx")

        model_path = next((p for p in candidate_paths if p.is_file()), None)
        if model_path is None:
            self._spoof_backend = "unavailable_reliability_zero"
            logger.info("No local AASIST-L/wav2vec2 ONNX spoof model found; audio spoof reliability=0.0.")
            return None

        try:
            import onnxruntime as ort

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = min(4, os.cpu_count() or 4)
            opts.inter_op_num_threads = 1
            self._spoof_session = ort.InferenceSession(
                str(model_path),
                sess_options=opts,
                providers=["CPUExecutionProvider"],
            )
            self._spoof_backend = f"onnx:{model_path.name}"
            logger.info("Loaded spoof detection ONNX model: %s", model_path.name)
        except Exception as exc:
            logger.warning("Spoof ONNX load failed (%s); setting audio reliability=0.0.", exc)
            self._spoof_session = None
            self._spoof_backend = "unavailable_reliability_zero"
        return self._spoof_session

    def detect_speech(self, pcm16: bytes, sample_rate: int = SAMPLE_RATE) -> tuple[bool, float]:
        """Run Silero VAD on PCM16 audio; return (has_speech, speech_ratio)."""
        audio = pcm16_to_float32(pcm16)
        if audio.size == 0:
            return False, 0.0

        # Quick silence check avoids unnecessary VAD tensor overhead
        rms = float(np.sqrt(np.mean(audio * audio)))
        if rms < 0.002:
            return False, 0.0

        vad = self._ensure_vad()
        if vad is not None:
            try:
                from silero_vad import get_speech_timestamps

                timestamps = get_speech_timestamps(
                    audio,
                    vad,
                    sampling_rate=sample_rate,
                    threshold=DEFAULT_VAD_THRESHOLD,
                    min_speech_duration_ms=150,
                    min_silence_duration_ms=100,
                )
                speech_samples = sum(int(seg["end"]) - int(seg["start"]) for seg in timestamps)
                ratio = min(1.0, speech_samples / float(audio.size))
                return ratio >= DEFAULT_MIN_SPEECH_RATIO, round(ratio, 4)
            except Exception as exc:
                logger.debug("Silero VAD inference failed (%s), using RMS fallback.", exc)

        # RMS fallback if Silero VAD unavailable
        frame_len = max(1, int(sample_rate * 0.03))
        frames = [audio[i : i + frame_len] for i in range(0, len(audio), frame_len)]
        voiced = sum(1 for f in frames if f.size > 0 and float(np.sqrt(np.mean(f * f))) >= 0.01)
        ratio = voiced / float(max(1, len(frames)))
        return ratio >= DEFAULT_MIN_SPEECH_RATIO, round(ratio, 4)

    def transcribe(self, pcm16: bytes, lang: str | None = None) -> tuple[str, str]:
        """Transcribe a 16 kHz PCM16 speech window via faster-whisper small INT8."""
        audio = pcm16_to_float32(pcm16)
        if audio.size < int(SAMPLE_RATE * 0.3):
            return "", (lang or "en")

        model = self._ensure_whisper()
        if model is None:
            return "", (lang or "en")

        whisper_lang = lang if lang in {"en", "hi", "mr"} else None
        try:
            segments, info = model.transcribe(
                audio,
                language=whisper_lang,
                beam_size=1,
                best_of=1,
                temperature=0.0,
                repetition_penalty=1.1,
                no_repeat_ngram_size=3,
                without_timestamps=True,
                max_new_tokens=64,
                vad_filter=False,
                condition_on_previous_text=False,
            )
            text = " ".join(seg.text.strip() for seg in segments if seg.text and seg.text.strip()).strip()
            detected_lang = getattr(info, "language", None) or whisper_lang or "en"
            if detected_lang not in {"en", "hi", "mr"}:
                detected_lang = whisper_lang or "en"
            return text, detected_lang
        except Exception as exc:
            logger.warning("faster-whisper transcription failed: %s", exc)
            return "", (lang or "en")

    def score_spoof(self, pcm16: bytes, audio_enabled: bool = True) -> LaneScore:
        """Run AASIST-L/wav2vec2 ONNX spoof detection; degrade cleanly to reliability=0.0 if unavailable."""
        if not audio_enabled or self._spoof_disabled:
            return LaneScore(score=0.0, reliability=0.0)

        session = self._ensure_spoof()
        if session is None:
            return LaneScore(score=0.0, reliability=0.0)

        audio = pcm16_to_float32(pcm16)
        if audio.size == 0:
            return LaneScore(score=0.0, reliability=0.0)

        var = float(np.var(audio))
        if var < 1e-10:
            return LaneScore(score=0.0, reliability=0.0)

        try:
            norm_audio = (audio - float(np.mean(audio))) / float(np.sqrt(var + 1e-7))
            input_name = session.get_inputs()[0].name
            inp = norm_audio.reshape(1, -1).astype(np.float32)
            outputs = session.run(None, {input_name: inp})
            logits = np.asarray(outputs[0], dtype=np.float32).squeeze()
            if logits.ndim == 0:
                spoof_prob = float(1.0 / (1.0 + np.exp(-logits)))
            elif logits.size >= 2:
                exps = np.exp(logits - np.max(logits))
                probs = exps / np.sum(exps)
                # Index 1 corresponds to spoof class in standard ASVspoof binary classifiers
                spoof_prob = float(probs[1])
            else:
                spoof_prob = float(1.0 / (1.0 + np.exp(-logits[0])))
            spoof_prob = max(0.0, min(1.0, spoof_prob))
            return LaneScore(score=round(spoof_prob, 4), reliability=SPOOF_MAX_RELIABILITY)
        except Exception as exc:
            logger.warning("Spoof inference failed (%s); degrading audio reliability to 0.0.", exc)
            return LaneScore(score=0.0, reliability=0.0)
