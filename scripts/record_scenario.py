"""Scenario audio recorder / offline SAPI speech WAV generator (SP).

Usage:
    python scripts/record_scenario.py --all
    python scripts/record_scenario.py --scenario digital_arrest
    python scripts/record_scenario.py --scenario custom_call --mic --seconds 12
"""

from __future__ import annotations

import argparse
import io
import json
import subprocess
import sys
import wave
from math import gcd
from pathlib import Path

import numpy as np
from scipy.signal import resample_poly

REPO_ROOT = Path(__file__).resolve().parents[1]
SCENARIOS_DIR = REPO_ROOT / "demo" / "scenarios"
AUDIO_DIR = REPO_ROOT / "demo" / "audio"
TARGET_SR = 16000


def _resample_wav_to_16k_mono(src_wav: Path, dst_wav: Path) -> float:
    with wave.open(str(src_wav), "rb") as wf:
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        framerate = wf.getframerate()
        raw = wf.readframes(wf.getnframes())

    if sampwidth != 2:
        raise ValueError(f"Expected 16-bit PCM WAV from synthesizer, got {sampwidth * 8}-bit")

    arr = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
    if channels > 1:
        arr = arr.reshape(-1, channels).mean(axis=1)

    if framerate != TARGET_SR and arr.size > 0:
        g = gcd(framerate, TARGET_SR)
        arr = resample_poly(arr, TARGET_SR // g, framerate // g).astype(np.float32)

    arr = np.clip(arr, -1.0, 1.0)
    pcm16 = (arr * 32767.0).astype("<i2")

    dst_wav.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(dst_wav), "wb") as out_wf:
        out_wf.setnchannels(1)
        out_wf.setsampwidth(2)
        out_wf.setframerate(TARGET_SR)
        out_wf.writeframes(pcm16.tobytes())

    return len(pcm16) / float(TARGET_SR)


def synthesize_text_to_wav(text: str, dst_wav: Path, rate: int = 0) -> float:
    """Synthesize spoken 16 kHz mono WAV offline using Windows System.Speech."""
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    raw_tmp = dst_wav.with_suffix(".tmp_sapi.wav")
    escaped_text = text.replace("'", "''")
    escaped_path = str(raw_tmp).replace("'", "''")

    ps_script = (
        "Add-Type -AssemblyName System.Speech; "
        "$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
        f"$synth.Rate = {rate}; "
        f"$synth.SetOutputToWaveFile('{escaped_path}'); "
        f"$synth.Speak('{escaped_text}'); "
        "$synth.Dispose();"
    )
    subprocess.run(
        ["powershell", "-NoProfile", "-Command", ps_script],
        check=True,
    )
    try:
        duration_s = _resample_wav_to_16k_mono(raw_tmp, dst_wav)
    finally:
        if raw_tmp.is_file():
            raw_tmp.unlink()
    return duration_s


def record_mic_wav(dst_wav: Path, seconds: int = 10) -> float:
    """Record live microphone audio into 16 kHz mono WAV if sounddevice is available."""
    try:
        import sounddevice as sd  # type: ignore[import-not-found]
    except ImportError as exc:
        raise RuntimeError(
            "Live microphone recording requires 'sounddevice' (pip install sounddevice)."
        ) from exc

    print(f"Recording {seconds}s from default microphone at {TARGET_SR} Hz...")
    audio = sd.rec(int(seconds * TARGET_SR), samplerate=TARGET_SR, channels=1, dtype="int16")
    sd.wait()

    dst_wav.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(dst_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(TARGET_SR)
        wf.writeframes(audio.tobytes())
    return float(seconds)


def build_scenario_wav(scenario_id: str) -> Path:
    scenario_path = SCENARIOS_DIR / f"{scenario_id}.json"
    if not scenario_path.is_file():
        raise FileNotFoundError(f"Scenario file not found: {scenario_path}")

    data = json.loads(scenario_path.read_text(encoding="utf-8"))
    turns = [str(t["text"]).strip() for t in data.get("turns", []) if str(t.get("text", "")).strip()]
    full_text = " ".join(turns)

    rel_wav = data.get("audio_wav") or f"demo/audio/{scenario_id}.wav"
    dst_wav = REPO_ROOT / rel_wav
    duration_s = synthesize_text_to_wav(full_text, dst_wav)
    print(f"Generated {dst_wav.relative_to(REPO_ROOT)} ({duration_s:.2f}s, 16kHz mono PCM16)")
    return dst_wav


def main() -> int:
    parser = argparse.ArgumentParser(description="Record or synthesize scenario WAVs for TrustVoice.")
    parser.add_argument("--scenario", help="Scenario ID in demo/scenarios/<id>.json")
    parser.add_argument("--all", action="store_true", help="Generate WAVs for all demo/scenarios/*.json")
    parser.add_argument("--mic", action="store_true", help="Record from live microphone instead of TTS")
    parser.add_argument("--seconds", type=int, default=10, help="Recording duration for --mic")
    parser.add_argument("--out", help="Optional custom output WAV path for --mic")
    args = parser.parse_args()

    if args.mic:
        out_path = Path(args.out) if args.out else AUDIO_DIR / f"{args.scenario or 'recording'}.wav"
        dur = record_mic_wav(out_path, seconds=args.seconds)
        print(f"Saved microphone WAV to {out_path} ({dur:.2f}s)")
        return 0

    if args.all:
        paths = sorted(SCENARIOS_DIR.glob("*.json"))
        if not paths:
            print("No scenarios found in demo/scenarios.", file=sys.stderr)
            return 1
        for p in paths:
            build_scenario_wav(p.stem)
        return 0

    if args.scenario:
        build_scenario_wav(args.scenario)
        return 0

    parser.print_help()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
