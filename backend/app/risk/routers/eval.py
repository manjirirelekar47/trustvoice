"""Evaluation endpoints reporting measured detection rate, false-alarm rate, and latency (SP)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Query

from app.risk.eval.runner import REPORT_PATH, run_evaluation

router = APIRouter(prefix="/api/risk/eval", tags=["risk-eval"])


@router.get("/summary")
async def get_eval_summary() -> dict[str, Any]:
    """Return the latest measured evaluation report, or run text evaluation if missing."""
    if Path(REPORT_PATH).is_file():
        return json.loads(Path(REPORT_PATH).read_text(encoding="utf-8"))
    return await run_evaluation(include_audio=False, save_report=True)


@router.post("/run")
async def trigger_eval_run(
    include_audio: bool = Query(default=False),
    save_report: bool = Query(default=True),
) -> dict[str, Any]:
    """Run the 20 scam + 20 genuine scripts (and optional 5 audio WAV runs) and save measured results."""
    return await run_evaluation(include_audio=include_audio, save_report=save_report)
