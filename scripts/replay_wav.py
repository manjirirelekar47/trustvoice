"""Replay a 16 kHz PCM16 WAV file through RealRiskEngine in 100 ms frames (SP).

Usage:
    python scripts/replay_wav.py demo/audio/digital_arrest.wav --caller-number +919876501234 --local-time 2026-12-11T22:45:00+05:30
"""

from __future__ import annotations

import argparse
import asyncio
import sys
import uuid
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.risk.audit_log import audit_log  # noqa: E402
from app.risk.engine import RealRiskEngine, decode_wav_to_pcm16_16k  # noqa: E402
from app.shared.event_bus import event_bus  # noqa: E402
from app.shared.interfaces import SessionMeta  # noqa: E402

FRAME_BYTES = 3200  # 100 ms of 16 kHz mono PCM16


async def _consume_events(session_id: str, stop_evt: asyncio.Event) -> None:
    async with event_bus.subscription(session_id) as queue:
        while not stop_evt.is_set() or not queue.empty():
            try:
                evt = await asyncio.wait_for(queue.get(), timeout=0.2)
            except asyncio.TimeoutError:
                continue
            etype = evt.get("type")
            if etype == "transcript.partial":
                print(f"  [transcript @ {evt['t_ms']}ms] ({evt['lang']}) {evt['text']}")
            elif etype == "risk.update":
                reasons = ", ".join(r["code"] for r in evt.get("reasons", []))
                stage = evt.get("stage", {})
                print(
                    f"  [risk @ {evt['t_ms']}ms] level={evt['level'].upper()} "
                    f"score={evt['score']:.3f} conf={evt['confidence']:.3f} "
                    f"stage={stage.get('script')}:{stage.get('index')}/{stage.get('total')} "
                    f"reasons=[{reasons}]"
                )
            elif etype == "audit.entry":
                print(f"  [audit #{evt['seq']}] {evt['event']} hash={evt['hash_prefix']}...")


async def replay_wav_file(
    wav_path: Path,
    caller_number: str | None,
    local_time: str | None,
    lang: str,
    audio_enabled: bool,
    realtime: bool,
) -> int:
    if not wav_path.is_file():
        print(f"Error: WAV file not found: {wav_path}", file=sys.stderr)
        return 1

    pcm16, duration_ms = decode_wav_to_pcm16_16k(wav_path.read_bytes())
    engine = RealRiskEngine(bus=event_bus, audit=audit_log)
    session_id = f"replay-{uuid.uuid4().hex[:8]}"
    meta = SessionMeta(
        caller_number=caller_number,
        local_time=local_time,
        lang=lang,  # type: ignore[arg-type]
    )

    print(f"Replaying {wav_path} ({duration_ms}ms, {len(pcm16)} PCM16 bytes) as session={session_id}")
    stop_evt = asyncio.Event()
    printer = asyncio.create_task(_consume_events(session_id, stop_evt))

    await engine.start_session(session_id, "live", meta)
    if session_id in engine._sessions:
        engine._sessions[session_id].audio_enabled = audio_enabled

    t_ms = 0
    for offset in range(0, len(pcm16), FRAME_BYTES):
        chunk = pcm16[offset : offset + FRAME_BYTES]
        t_ms += 100
        await engine.ingest_audio(session_id, chunk, t_ms)
        if realtime:
            await asyncio.sleep(0.1)

    # Wait for bounded window queue to drain before ending session
    if engine._window_queue is not None:
        await engine._window_queue.join()

    summary = await engine.end_session(session_id)
    stop_evt.set()
    await printer
    await engine.shutdown()

    verify = await audit_log.verify()
    print(
        f"\nFinal Summary: level={summary.final_level.upper()} score={summary.final_score:.3f} "
        f"conf={summary.confidence:.3f} stage={summary.stage.script}({summary.stage.index}/{summary.stage.total})"
    )
    print(f"Audit Chain: valid={verify.valid}, total_rows={verify.total_rows}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Replay a WAV file through RealRiskEngine.")
    parser.add_argument("wav", help="Path to WAV file")
    parser.add_argument("--caller-number", default="+919876501234", help="Caller number metadata")
    parser.add_argument("--local-time", default="2026-12-11T22:45:00+05:30", help="ISO-8601 local time")
    parser.add_argument("--lang", default="en", choices=["en", "hi", "mr"], help="Language hint")
    parser.add_argument("--no-audio-lane", action="store_true", help="Disable audio spoof lane")
    parser.add_argument("--realtime", action="store_true", help="Pace frames at real-time 100ms")
    args = parser.parse_args()

    return asyncio.run(
        replay_wav_file(
            wav_path=Path(args.wav),
            caller_number=args.caller_number,
            local_time=args.local_time,
            lang=args.lang,
            audio_enabled=not args.no_audio_lane,
            realtime=args.realtime,
        )
    )


if __name__ == "__main__":
    raise SystemExit(main())
