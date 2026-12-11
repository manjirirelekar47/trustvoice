"""Academy REST API router (`/api/academy/*`) owned by SG."""

from __future__ import annotations

import json
import random
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field
from sqlmodel import Session, delete, select

from app.academy.adaptive import select_next_drill
from app.academy.models import AcadDrillRun, AcadQuizAttempt
from app.academy.scoring import score_drill_run
from app.academy.seed_loader import (
    load_drills_seed,
    load_hub_seed,
    load_quiz_seed,
    load_rights_seed,
    load_taxonomy,
    normalize_lang,
    pick_text,
)
from app.shared.db import get_session

router = APIRouter(prefix="/api/academy", tags=["academy"])

CUE_LABELS_I18N: dict[str, dict[str, str]] = {
    "authority": {
        "en": "Fake authority claim",
        "hi": "नकली अधिकार दावा",
        "mr": "खोटा अधिकार दावा",
    },
    "family_claim": {
        "en": "Family emergency claim",
        "hi": "पारिवारिक आपातकाल दावा",
        "mr": "कौटुंबिक आणीबाणीचा दावा",
    },
    "urgency": {
        "en": "Artificial urgency",
        "hi": "अनावश्यक जल्दबाज़ी",
        "mr": "कृत्रिम घाई व दबाव",
    },
    "arrest_threat": {
        "en": "Arrest / warrant threat",
        "hi": "गिरफ्तारी / वारंट धमकी",
        "mr": "अटक / वॉरंटची धमकी",
    },
    "secrecy": {
        "en": "Secrecy demand",
        "hi": "गोपनीयता की मांग",
        "mr": "गुप्त ठेवण्याची मागणी",
    },
    "stay_on_line": {
        "en": "Stay-on-line isolation",
        "hi": "कॉल पर रोके रखना",
        "mr": "कॉलवर अडकवून ठेवणे",
    },
    "otp": {
        "en": "OTP / PIN ask",
        "hi": "OTP / पिन की मांग",
        "mr": "OTP / PIN ची मागणी",
    },
    "money": {
        "en": "Money / UPI transfer ask",
        "hi": "पैसा / UPI की मांग",
        "mr": "पैसा / UPI ची मागणी",
    },
    "cash_courier": {
        "en": "Cash / courier handover",
        "hi": "नकद / कूरियर मांग",
        "mr": "रोख / कुरियर सुपूर्दगी",
    },
}


class QuizAnswerInput(BaseModel):
    question_id: str
    selected_option: str


class QuizSubmitRequest(BaseModel):
    lang: str = "en"
    answers: list[QuizAnswerInput] = Field(min_length=1)


class DrillSubmitRequest(BaseModel):
    action_id: str
    time_to_verify_ms: int = Field(ge=0)
    flags_spotted: list[str] = Field(default_factory=list)
    difficulty: int = Field(default=1, ge=1, le=3)
    lang: str = "en"


def _load_runs_dicts(session: Session) -> list[dict[str, Any]]:
    rows = session.exec(select(AcadDrillRun).order_by(AcadDrillRun.id)).all()
    return [
        {
            "id": row.id,
            "drill_id": row.drill_id,
            "channel": row.channel,
            "difficulty": row.difficulty,
            "action_id": row.action_id,
            "paused": row.paused,
            "time_to_verify_ms": row.time_to_verify_ms,
            "flags_spotted": json.loads(row.flags_spotted_json),
            "flags_missed": json.loads(row.flags_missed_json),
            "paid_or_shared_otp": row.paid_or_shared_otp,
            "verified_separate_channel": row.verified_separate_channel,
            "score": row.score,
            "created_at": row.created_at.isoformat(),
        }
        for row in rows
    ]


def _serialize_cues(lang: str) -> list[dict[str, Any]]:
    taxonomy = load_taxonomy()
    items: list[dict[str, Any]] = []
    for cue_id, info in taxonomy.get("cues", {}).items():
        items.append(
            {
                "id": cue_id,
                "stage": info.get("stage"),
                "weight": info.get("w"),
                "label": pick_text(CUE_LABELS_I18N.get(cue_id, {"en": cue_id}), lang),
                "description": info.get("reason", ""),
            }
        )
    return items


def _serialize_drill(drill: dict[str, Any], lang: str, recommended_difficulty: int) -> dict[str, Any]:
    return {
        "id": drill["id"],
        "channel": drill["channel"],
        "script_type": drill["script_type"],
        "base_difficulty": drill["base_difficulty"],
        "active_difficulty": max(int(drill["base_difficulty"]), recommended_difficulty),
        "cues": drill["cues"],
        "title": pick_text(drill["title"], lang),
        "caller_label": pick_text(drill["caller_label"], lang),
        "summary": pick_text(drill["summary"], lang),
        "harder_note": pick_text(drill["harder_note"], lang),
        "turns": [
            {
                "t_s": turn["t_s"],
                "speaker": turn["speaker"],
                "text": pick_text(turn["text"], lang),
            }
            for turn in drill["turns"]
        ],
        "actions": [
            {
                "id": action["id"],
                "label": pick_text(action["label"], lang),
            }
            for action in drill["actions"]
        ],
    }


@router.get("/overview")
async def get_overview(
    lang: str = Query("en"),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """Return Academy Safety Score summary, quiz stats, and adaptive next drill."""
    loc = normalize_lang(lang)
    drills_seed = load_drills_seed()
    runs = _load_runs_dicts(session)
    quiz_attempts = session.exec(select(AcadQuizAttempt).order_by(AcadQuizAttempt.id)).all()
    rec = select_next_drill(drills_seed["drills"], runs)

    avg_drill_score = round(sum(r["score"] for r in runs) / len(runs)) if runs else None
    latest_drill_score = runs[-1]["score"] if runs else None
    pause_rate_pct = (
        round(100 * sum(1 for r in runs if r["paused"]) / len(runs)) if runs else None
    )
    avg_verify_ms = (
        round(sum(r["time_to_verify_ms"] for r in runs) / len(runs)) if runs else None
    )

    quiz_history = [
        {
            "id": att.id,
            "correct_count": att.correct_count,
            "total_count": att.total_count,
            "score_pct": att.score_pct,
            "missed_cues": json.loads(att.missed_cues_json),
            "lang": att.lang,
            "created_at": att.created_at.isoformat(),
        }
        for att in reversed(quiz_attempts[-10:])
    ]

    return {
        "lang": loc,
        "safety_score": latest_drill_score if latest_drill_score is not None else 100,
        "average_drill_score": avg_drill_score,
        "pause_rate_pct": pause_rate_pct,
        "avg_time_to_verify_ms": avg_verify_ms,
        "drill_runs_count": len(runs),
        "quiz_attempts_count": len(quiz_attempts),
        "latest_quiz_pct": quiz_attempts[-1].score_pct if quiz_attempts else None,
        "consecutive_safe_runs": rec.consecutive_safe_runs,
        "recommended_difficulty": rec.recommended_difficulty,
        "missed_flag_counts": rec.missed_flag_counts,
        "next_drill": {
            "drill_id": rec.drill_id,
            "targeted_flags": rec.targeted_flags,
            "recommended_difficulty": rec.recommended_difficulty,
            "reason_key": rec.reason_key,
        },
        "simulation_notice": pick_text(drills_seed["simulation_notice"], loc),
        "recent_runs": list(reversed(runs[-10:])),
        "recent_quiz_attempts": quiz_history,
    }


@router.get("/quiz/round")
async def get_quiz_round(
    lang: str = Query("en"),
    count: int = Query(5, ge=1, le=16),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """Return a 5-question quiz round from the 16-question offline bank."""
    loc = normalize_lang(lang)
    questions = load_quiz_seed()["questions"]

    attempts = session.exec(select(AcadQuizAttempt).order_by(AcadQuizAttempt.id)).all()
    seen_ids: set[str] = set()
    for att in attempts:
        seen_ids.update(json.loads(att.question_ids_json))

    unseen = [q for q in questions if q["id"] not in seen_ids]
    seen = [q for q in questions if q["id"] in seen_ids]
    random.shuffle(unseen)
    random.shuffle(seen)
    chosen = (unseen + seen)[:count]

    return {
        "lang": loc,
        "total_bank_size": len(questions),
        "round_size": len(chosen),
        "questions": [
            {
                "id": q["id"],
                "category": q["category"],
                "cues": q["cues"],
                "prompt": pick_text(q["prompt"], loc),
                "options": [
                    {"id": opt["id"], "text": pick_text(opt["text"], loc)}
                    for opt in q["options"]
                ],
            }
            for q in chosen
        ],
    }


@router.post("/quiz/submit")
async def submit_quiz_round(
    payload: QuizSubmitRequest,
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """Score a quiz round, persist `acad_quiz_attempts`, and return explanations."""
    loc = normalize_lang(payload.lang)
    bank = {q["id"]: q for q in load_quiz_seed()["questions"]}

    correct_count = 0
    missed_cues: list[str] = []
    results: list[dict[str, Any]] = []
    question_ids: list[str] = []

    for ans in payload.answers:
        q = bank.get(ans.question_id)
        if q is None:
            raise HTTPException(status_code=404, detail=f"Unknown question_id: {ans.question_id}")
        question_ids.append(q["id"])
        is_correct = ans.selected_option == q["correct_option"]
        if is_correct:
            correct_count += 1
        else:
            missed_cues.extend(q.get("cues", []))
        results.append(
            {
                "question_id": q["id"],
                "selected_option": ans.selected_option,
                "correct_option": q["correct_option"],
                "is_correct": is_correct,
                "explanation": pick_text(q["explanation"], loc),
                "cues": q.get("cues", []),
            }
        )

    total = len(payload.answers)
    score_pct = round(100 * correct_count / total) if total else 0
    unique_missed = list(dict.fromkeys(missed_cues))

    attempt = AcadQuizAttempt(
        lang=loc,
        question_ids_json=json.dumps(question_ids),
        correct_count=correct_count,
        total_count=total,
        score_pct=score_pct,
        missed_cues_json=json.dumps(unique_missed),
    )
    session.add(attempt)
    session.commit()
    session.refresh(attempt)

    return {
        "attempt_id": attempt.id,
        "correct_count": correct_count,
        "total_count": total,
        "score_pct": score_pct,
        "missed_cues": unique_missed,
        "results": results,
    }


@router.get("/drills")
async def list_drills(
    lang: str = Query("en"),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """List the 4 simulation drills (2 call, 2 SMS), taxonomy cues, and adaptive recommendation."""
    loc = normalize_lang(lang)
    seed = load_drills_seed()
    runs = _load_runs_dicts(session)
    rec = select_next_drill(seed["drills"], runs)

    return {
        "lang": loc,
        "simulation_notice": pick_text(seed["simulation_notice"], loc),
        "cues_catalog": _serialize_cues(loc),
        "drills": [
            _serialize_drill(d, loc, rec.recommended_difficulty) for d in seed["drills"]
        ],
        "recommendation": {
            "drill_id": rec.drill_id,
            "targeted_flags": rec.targeted_flags,
            "recommended_difficulty": rec.recommended_difficulty,
            "consecutive_safe_runs": rec.consecutive_safe_runs,
            "missed_flag_counts": rec.missed_flag_counts,
            "reason_key": rec.reason_key,
        },
        "recent_runs": list(reversed(runs[-10:])),
    }


@router.get("/drills/next")
async def get_next_adaptive_drill(
    lang: str = Query("en"),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """Return the adaptive next drill targeting missed red flags and difficulty tier."""
    loc = normalize_lang(lang)
    seed = load_drills_seed()
    runs = _load_runs_dicts(session)
    rec = select_next_drill(seed["drills"], runs)
    drill_map = {d["id"]: d for d in seed["drills"]}
    chosen = drill_map[rec.drill_id]

    return {
        "lang": loc,
        "recommendation": {
            "drill_id": rec.drill_id,
            "targeted_flags": rec.targeted_flags,
            "recommended_difficulty": rec.recommended_difficulty,
            "consecutive_safe_runs": rec.consecutive_safe_runs,
            "missed_flag_counts": rec.missed_flag_counts,
            "reason_key": rec.reason_key,
        },
        "drill": _serialize_drill(chosen, loc, rec.recommended_difficulty),
    }


@router.post("/drills/{drill_id}/submit")
async def submit_drill_run(
    drill_id: str,
    payload: DrillSubmitRequest,
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """Score a drill simulation run, persist it, and return next adaptive recommendation."""
    loc = normalize_lang(payload.lang)
    seed = load_drills_seed()
    drill = next((d for d in seed["drills"] if d["id"] == drill_id), None)
    if drill is None:
        raise HTTPException(status_code=404, detail=f"Unknown drill_id: {drill_id}")

    action = next((a for a in drill["actions"] if a["id"] == payload.action_id), None)
    if action is None:
        raise HTTPException(status_code=400, detail=f"Invalid action_id: {payload.action_id}")

    scored = score_drill_run(
        expected_cues=drill["cues"],
        flags_spotted=payload.flags_spotted,
        paused=bool(action["paused"]),
        time_to_verify_ms=payload.time_to_verify_ms,
        paid_or_shared_otp=bool(action["paid_or_shared_otp"]),
        verified_separate_channel=bool(action["verified_separate_channel"]),
    )

    row = AcadDrillRun(
        drill_id=drill["id"],
        channel=drill["channel"],
        difficulty=payload.difficulty,
        action_id=action["id"],
        paused=scored.paused,
        time_to_verify_ms=scored.time_to_verify_ms,
        flags_spotted_json=json.dumps(scored.flags_spotted),
        flags_missed_json=json.dumps(scored.flags_missed),
        paid_or_shared_otp=scored.paid_or_shared_otp,
        verified_separate_channel=scored.verified_separate_channel,
        score=scored.score,
        lang=loc,
    )
    session.add(row)
    session.commit()
    session.refresh(row)

    runs = _load_runs_dicts(session)
    rec = select_next_drill(seed["drills"], runs)

    return {
        "run_id": row.id,
        "drill_id": drill["id"],
        "channel": drill["channel"],
        "paused": scored.paused,
        "time_to_verify_ms": scored.time_to_verify_ms,
        "flags_spotted": scored.flags_spotted,
        "flags_missed": scored.flags_missed,
        "paid_or_shared_otp": scored.paid_or_shared_otp,
        "verified_separate_channel": scored.verified_separate_channel,
        "score": scored.score,
        "raw_score": scored.raw_score,
        "breakdown": scored.breakdown,
        "next_recommendation": {
            "drill_id": rec.drill_id,
            "targeted_flags": rec.targeted_flags,
            "recommended_difficulty": rec.recommended_difficulty,
            "consecutive_safe_runs": rec.consecutive_safe_runs,
            "reason_key": rec.reason_key,
        },
    }


@router.get("/hub")
async def get_awareness_hub(lang: str = Query("en")) -> dict[str, Any]:
    """Return offline Awareness Hub patterns, official portals, and taxonomy glossary."""
    loc = normalize_lang(lang)
    hub = load_hub_seed()
    return {
        "lang": loc,
        "patterns": [
            {
                "id": p["id"],
                "cues": p["cues"],
                "title": pick_text(p["title"], loc),
                "summary": pick_text(p["summary"], loc),
                "what_to_do": pick_text(p["what_to_do"], loc),
            }
            for p in hub["patterns"]
        ],
        "portals": [
            {
                "id": portal["id"],
                "name": pick_text(portal["name"], loc),
                "url": portal["url"],
                "display_url": portal["display_url"],
                "description": pick_text(portal["description"], loc),
                "source": portal["source"],
            }
            for portal in hub["portals"]
        ],
        "cues_catalog": _serialize_cues(loc),
    }


@router.get("/rights")
async def get_rights_and_1930(lang: str = Query("en")) -> dict[str, Any]:
    """Return India Code legal rights (IT Act 66C/66D, BNS 319) and 1930 Golden-Hour guide."""
    loc = normalize_lang(lang)
    seed = load_rights_seed()
    guide = seed["guide_1930"]
    return {
        "lang": loc,
        "laws": [
            {
                "id": law["id"],
                "act": pick_text(law["act"], loc),
                "section": law["section"],
                "title": pick_text(law["title"], loc),
                "punishment_summary": pick_text(law["punishment_summary"], loc),
                "statutory_text": law["statutory_text"],
                "plain_summary": pick_text(law["plain_summary"], loc),
                "source_label": law["source_label"],
                "source_url": law["source_url"],
            }
            for law in seed["laws"]
        ],
        "guide_1930": {
            "helpline": guide["helpline"],
            "portal_url": guide["portal_url"],
            "chakshu_url": guide["chakshu_url"],
            "title": pick_text(guide["title"], loc),
            "intro": pick_text(guide["intro"], loc),
            "steps": [
                {
                    "step": s["step"],
                    "title": pick_text(s["title"], loc),
                    "detail": pick_text(s["detail"], loc),
                }
                for s in guide["steps"]
            ],
            "checklist": pick_text(guide["checklist"], loc),
        },
    }


class ResetAcademyRequest(BaseModel):
    confirm: str


@router.post("/reset")
async def reset_academy_progress(
    payload: ResetAcademyRequest | None = None,
    x_confirm_reset: str | None = Header(default=None, alias="X-Confirm-Reset"),
    session: Session = Depends(get_session),
) -> dict[str, str]:
    """Reset Academy drill runs and quiz attempts (requires explicit confirmation)."""
    if (
        payload is None
        or payload.confirm != "RESET_ACADEMY"
        or (x_confirm_reset or "").strip().lower() != "true"
    ):
        raise HTTPException(
            status_code=403,
            detail="Explicit reset confirmation header and token required.",
        )
    session.exec(delete(AcadDrillRun))
    session.exec(delete(AcadQuizAttempt))
    session.commit()
    return {"status": "reset"}
