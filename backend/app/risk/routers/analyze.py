"""REST endpoints for WAV analysis, Quick Check testing, and engine diagnostics (SP)."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from app.risk.engine import risk_engine
from app.shared.interfaces import LangCode, QuickCheckAnswers, SessionMeta

router = APIRouter(prefix="/api/risk", tags=["risk"])


class QuickCheckRequest(BaseModel):
    """REST payload for running 4-tap Quick Check through the real RiskEngine."""

    session_id: str | None = None
    caller_number: str | None = None
    local_time: str | None = None
    lang: LangCode = "en"
    answers: QuickCheckAnswers


@router.get("/status")
async def risk_status() -> dict[str, Any]:
    """Return current Audio/Conversation/Context engine status."""
    return {
        "status": "ok",
        "models": risk_engine._audio.status,
        "max_window_queue": risk_engine._max_queue_size,
        "dropped_windows": risk_engine._dropped_windows,
        "degradation": {
            "spoof_disabled": risk_engine._spoof_latency_disabled,
            "whisper_degraded": risk_engine._whisper_latency_degraded,
        },
        "active_sessions": len(risk_engine._sessions),
    }


@router.post("/analyze-wav")
async def analyze_wav(
    file: UploadFile = File(...),
    caller_number: str | None = Form(default=None),
    local_time: str | None = Form(default=None),
    lang: LangCode = Form(default="en"),
    audio_enabled: bool = Form(default=True),
) -> dict[str, Any]:
    """Analyze an uploaded WAV file in 3s/1.5s windows via RealRiskEngine."""
    wav_bytes = await file.read()
    if not wav_bytes:
        raise HTTPException(status_code=400, detail="Uploaded WAV file is empty.")

    meta = SessionMeta(
        caller_number=caller_number or None,
        local_time=local_time or None,
        lang=lang,
    )
    try:
        return await risk_engine.analyze_wav_bytes(
            wav_bytes=wav_bytes,
            meta=meta,
            audio_enabled=audio_enabled,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to decode or analyze WAV: {exc}") from exc


@router.post("/quick-check")
async def run_quick_check(body: QuickCheckRequest) -> dict[str, Any]:
    """Evaluate 4-tap Quick Check answers through the real fusion engine."""
    sid = body.session_id or f"qc-{uuid.uuid4().hex[:8]}"
    meta = SessionMeta(
        caller_number=body.caller_number,
        local_time=body.local_time,
        lang=body.lang,
    )
    await risk_engine.start_session(sid, "quick", meta)
    await risk_engine.ingest_quick_check(sid, body.answers)
    state = risk_engine._sessions.get(sid)
    last_update = state.last_update.model_dump() if state and state.last_update else None
    summary = await risk_engine.end_session(sid)
    return {
        "session_id": sid,
        "update": last_update,
        "summary": summary.model_dump(),
    }
