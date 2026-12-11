"""Evaluation runner for 20 scam + 20 genuine scripts and 5 recorded audio runs (SP)."""

from __future__ import annotations

import json
import statistics
import tempfile
import time
from pathlib import Path
from typing import Any

from sqlalchemy import create_engine

from app.risk.audit_log import SQLiteAuditLog
from app.risk.engine import RealRiskEngine
from app.risk.eval.dataset import AUDIO_EVAL_RUNS, GENUINE_SCRIPTS, SCAM_SCRIPTS, EvalScript
from app.shared.interfaces import SessionMeta

REPO_ROOT = Path(__file__).resolve().parents[4]
REPORT_PATH = Path(__file__).resolve().parent / "eval_report.json"


async def _eval_one_script(engine: RealRiskEngine, script: EvalScript) -> dict[str, Any]:
    t0 = time.perf_counter()
    sid = f"eval-{script.id}"
    meta = SessionMeta(
        caller_number=script.caller_number,
        local_time=script.local_time,
        lang=script.lang,  # type: ignore[arg-type]
    )
    await engine.start_session(sid, "live", meta)
    last_update = None
    for idx, turn_text in enumerate(script.turns):
        last_update = await engine.ingest_transcript_turn(
            session_id=sid,
            text=turn_text,
            t_ms=(idx + 1) * 3000,
            lang=script.lang,
        )
    summary = await engine.end_session(sid)
    latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    detected_scam = summary.final_level in {"high", "critical"}
    passed = detected_scam if script.category == "scam" else (not detected_scam)
    return {
        "id": script.id,
        "category": script.category,
        "expected_script": script.expected_script,
        "predicted_level": summary.final_level,
        "predicted_score": summary.final_score,
        "confidence": summary.confidence,
        "predicted_script": summary.stage.script,
        "stage_index": summary.stage.index,
        "reason_codes": [r.code for r in summary.reasons],
        "detected_scam": detected_scam,
        "passed": passed,
        "latency_ms": latency_ms,
        "last_lanes": last_update.lanes.model_dump() if last_update else None,
    }


async def run_evaluation(
    include_audio: bool = True,
    save_report: bool = True,
) -> dict[str, Any]:
    """Run 20 scam + 20 genuine scripts (and optional 5 audio WAV runs) through RealRiskEngine."""
    with tempfile.TemporaryDirectory() as tmpdir:
        db_file = Path(tmpdir) / "eval_audit.db"
        eval_engine = create_engine(
            f"sqlite:///{db_file.as_posix()}",
            connect_args={"check_same_thread": False},
        )
        try:
            eval_audit = SQLiteAuditLog(db_engine=eval_engine, bus=None)
            engine = RealRiskEngine(bus=None, audit=eval_audit)

            scam_results: list[dict[str, Any]] = []
            for script in SCAM_SCRIPTS:
                scam_results.append(await _eval_one_script(engine, script))

            genuine_results: list[dict[str, Any]] = []
            for script in GENUINE_SCRIPTS:
                genuine_results.append(await _eval_one_script(engine, script))

            scam_detected = sum(1 for r in scam_results if r["detected_scam"])
            false_alarms = sum(1 for r in genuine_results if r["detected_scam"])

            detection_rate = round(scam_detected / len(scam_results), 4) if scam_results else 0.0
            false_alarm_rate = round(false_alarms / len(genuine_results), 4) if genuine_results else 0.0

            all_latencies = [r["latency_ms"] for r in scam_results + genuine_results]
            sorted_lat = sorted(all_latencies)
            p95_idx = min(len(sorted_lat) - 1, int(0.95 * len(sorted_lat))) if sorted_lat else 0

            audio_results: list[dict[str, Any]] = []
            if include_audio:
                for run_spec in AUDIO_EVAL_RUNS:
                    wav_path = REPO_ROOT / run_spec["wav_rel"]
                    if not wav_path.is_file():
                        audio_results.append(
                            {
                                "id": run_spec["id"],
                                "wav": run_spec["wav_rel"],
                                "status": "missing_wav",
                                "passed": False,
                            }
                        )
                        continue
                    wav_bytes = wav_path.read_bytes()
                    res = await engine.analyze_wav_bytes(
                        wav_bytes=wav_bytes,
                        meta=SessionMeta(
                            caller_number=run_spec["caller_number"],
                            local_time=run_spec["local_time"],
                            lang=run_spec["lang"],  # type: ignore[arg-type]
                        ),
                        audio_enabled=True,
                        session_id=f"eval-{run_spec['id']}",
                    )
                    final_level = res["summary"]["final_level"]
                    detected = final_level in {"high", "critical"}
                    passed = detected if run_spec["expected_category"] == "scam" else (not detected)
                    audio_results.append(
                        {
                            "id": run_spec["id"],
                            "wav": run_spec["wav_rel"],
                            "expected_category": run_spec["expected_category"],
                            "duration_ms": res["duration_ms"],
                            "window_count": res["window_count"],
                            "final_level": final_level,
                            "final_score": res["summary"]["final_score"],
                            "confidence": res["summary"]["confidence"],
                            "stage": res["summary"]["stage"],
                            "reason_codes": [r["code"] for r in res["summary"]["reasons"]],
                            "transcript_segments": len(res["transcripts"]),
                            "total_latency_ms": res["total_latency_ms"],
                            "model_status": res["model_status"],
                            "passed": passed,
                        }
                    )

            audit_verify = eval_audit.verify_sync()
            await engine.shutdown()
        finally:
            eval_engine.dispose()

    report: dict[str, Any] = {
        "scam_total": len(scam_results),
        "scam_detected": scam_detected,
        "detection_rate": detection_rate,
        "genuine_total": len(genuine_results),
        "false_alarms": false_alarms,
        "false_alarm_rate": false_alarm_rate,
        "targets": {
            "detection_rate_min": 0.90,
            "false_alarm_rate_max": 0.10,
            "meets_targets": detection_rate >= 0.90 and false_alarm_rate <= 0.10,
        },
        "latency_ms": {
            "mean": round(statistics.mean(all_latencies), 2) if all_latencies else 0.0,
            "p50": round(statistics.median(all_latencies), 2) if all_latencies else 0.0,
            "p95": round(sorted_lat[p95_idx], 2) if sorted_lat else 0.0,
            "max": round(max(all_latencies), 2) if all_latencies else 0.0,
        },
        "audio_runs_total": len(audio_results),
        "audio_runs_passed": sum(1 for r in audio_results if r.get("passed")),
        "audio_runs": audio_results,
        "audit_chain_valid": audit_verify.valid,
        "audit_rows": audit_verify.total_rows,
        "scam_details": scam_results,
        "genuine_details": genuine_results,
    }

    if save_report:
        REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
        REPORT_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")

    return report
