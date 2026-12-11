"""Unit and API tests for Scam Drill Academy (SG)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel

from app.academy.adaptive import select_next_drill
from app.academy.devserver import app
from app.academy.scoring import score_drill_run
from app.academy.seed_loader import (
    load_drills_seed,
    load_hub_seed,
    load_quiz_seed,
    load_rights_seed,
    load_taxonomy,
)
from app.shared.db import get_session


def test_seed_data_integrity() -> None:
    taxonomy_cues = set(load_taxonomy()["cues"].keys())

    quiz = load_quiz_seed()["questions"]
    assert len(quiz) >= 15
    for q in quiz:
        assert set(q["prompt"].keys()) >= {"en", "hi", "mr"}
        assert set(q["explanation"].keys()) >= {"en", "hi", "mr"}
        assert len(q["options"]) == 4
        for opt in q["options"]:
            assert set(opt["text"].keys()) >= {"en", "hi", "mr"}
        for cue in q["cues"]:
            assert cue in taxonomy_cues

    drills = load_drills_seed()["drills"]
    assert len(drills) == 4
    assert sum(1 for d in drills if d["channel"] == "call") == 2
    assert sum(1 for d in drills if d["channel"] == "sms") == 2
    for d in drills:
        assert set(d["title"].keys()) >= {"en", "hi", "mr"}
        for cue in d["cues"]:
            assert cue in taxonomy_cues

    rights = load_rights_seed()
    sections = {law["section"] for law in rights["laws"]}
    assert {"Section 66C", "Section 66D", "Section 319"} <= sections
    for law in rights["laws"]:
        assert "indiacode.nic.in" in law["source_url"]
    assert rights["guide_1930"]["helpline"] == "1930"

    hub = load_hub_seed()
    assert len(hub["patterns"]) == 4
    assert len(hub["portals"]) >= 3


def test_drill_scoring_formula() -> None:
    # Perfect paused + separate channel verify under 60s -> capped at 100 (raw 110)
    perfect = score_drill_run(
        expected_cues=["authority", "urgency", "otp"],
        flags_spotted=["authority", "urgency", "otp"],
        paused=True,
        time_to_verify_ms=12_000,
        paid_or_shared_otp=False,
        verified_separate_channel=True,
    )
    assert perfect.score == 100
    assert perfect.raw_score == 110
    assert perfect.flags_missed == []
    assert perfect.paused is True

    # Pay/OTP (-50), over 60s (-10), 2 missed flags (-10) => 30
    risky = score_drill_run(
        expected_cues=["authority", "urgency", "otp"],
        flags_spotted=["authority"],
        paused=False,
        time_to_verify_ms=75_000,
        paid_or_shared_otp=True,
        verified_separate_channel=False,
    )
    assert risky.score == 30
    assert risky.flags_missed == ["urgency", "otp"]
    assert risky.breakdown["paid_or_shared_otp_penalty"] == -50
    assert risky.breakdown["slow_verify_penalty"] == -10
    assert risky.breakdown["missed_flags_penalty"] == -10


def test_adaptive_targets_missed_flags_and_raises_difficulty() -> None:
    drills = load_drills_seed()["drills"]

    # Missing cash_courier must recommend drill_sms_courier_cash
    rec_missed = select_next_drill(
        drills,
        [
            {
                "drill_id": "drill_call_digital_arrest",
                "paused": True,
                "paid_or_shared_otp": False,
                "flags_missed": ["cash_courier"],
            }
        ],
    )
    assert rec_missed.drill_id == "drill_sms_courier_cash"
    assert "cash_courier" in rec_missed.targeted_flags
    assert rec_missed.recommended_difficulty == 1

    # Two consecutive safe runs raise difficulty from 1 to 2
    rec_harder = select_next_drill(
        drills,
        [
            {"drill_id": "drill_call_digital_arrest", "paused": True, "paid_or_shared_otp": False, "flags_missed": []},
            {"drill_id": "drill_sms_bank_otp", "paused": True, "paid_or_shared_otp": False, "flags_missed": []},
        ],
    )
    assert rec_harder.consecutive_safe_runs == 2
    assert rec_harder.recommended_difficulty == 2

    # Four consecutive safe runs raise difficulty to 3
    rec_max = select_next_drill(
        drills,
        [
            {"drill_id": "drill_call_digital_arrest", "paused": True, "paid_or_shared_otp": False, "flags_missed": []},
            {"drill_id": "drill_sms_bank_otp", "paused": True, "paid_or_shared_otp": False, "flags_missed": []},
            {"drill_id": "drill_call_family_emergency", "paused": True, "paid_or_shared_otp": False, "flags_missed": []},
            {"drill_id": "drill_sms_courier_cash", "paused": True, "paid_or_shared_otp": False, "flags_missed": []},
        ],
    )
    assert rec_max.consecutive_safe_runs == 4
    assert rec_max.recommended_difficulty == 3


@pytest.fixture()
def client() -> TestClient:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)

    def _override_session():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_session] = _override_session
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()


def test_academy_api_end_to_end(client: TestClient) -> None:
    assert client.get("/api/academy/health").status_code == 200

    # Quiz round + submit
    round_resp = client.get("/api/academy/quiz/round?lang=mr&count=5")
    assert round_resp.status_code == 200
    round_data = round_resp.json()
    assert len(round_data["questions"]) == 5
    assert round_data["total_bank_size"] >= 15

    submit_quiz = client.post(
        "/api/academy/quiz/submit",
        json={
            "lang": "mr",
            "answers": [
                {"question_id": q["id"], "selected_option": "a"}
                for q in round_data["questions"]
            ],
        },
    )
    assert submit_quiz.status_code == 200
    assert submit_quiz.json()["total_count"] == 5

    # Drills list & submit with missed flags -> adaptive next picks matching drill
    drills_resp = client.get("/api/academy/drills?lang=hi")
    assert drills_resp.status_code == 200
    assert len(drills_resp.json()["drills"]) == 4

    run_resp = client.post(
        "/api/academy/drills/drill_call_digital_arrest/submit",
        json={
            "action_id": "pause_verify_circle",
            "time_to_verify_ms": 18000,
            "flags_spotted": ["authority", "arrest_threat"],
            "lang": "hi",
        },
    )
    assert run_resp.status_code == 200
    run_data = run_resp.json()
    assert run_data["paused"] is True
    assert run_data["time_to_verify_ms"] == 18000
    assert run_data["flags_missed"] == ["secrecy", "money"]
    assert run_data["score"] == 100  # 100 - 10 (2 missed flags) + 10 (separate channel) = 100

    # Wait: verify exact arithmetic above: 100 - 10 + 10 = 100!
    assert run_data["breakdown"]["missed_flags_penalty"] == -10
    assert run_data["breakdown"]["separate_channel_bonus"] == 10

    next_resp = client.get("/api/academy/drills/next?lang=en")
    assert next_resp.status_code == 200
    rec = next_resp.json()["recommendation"]
    assert set(rec["targeted_flags"]) >= {"secrecy", "money"}

    # Offline Hub & Rights
    hub_resp = client.get("/api/academy/hub?lang=mr")
    assert hub_resp.status_code == 200
    assert len(hub_resp.json()["patterns"]) == 4

    rights_resp = client.get("/api/academy/rights?lang=en")
    assert rights_resp.status_code == 200
    assert len(rights_resp.json()["laws"]) == 3
    assert rights_resp.json()["guide_1930"]["helpline"] == "1930"

    # Reset without explicit confirmation must be rejected
    assert client.post("/api/academy/reset").status_code == 403
    assert client.get("/api/academy/overview").json()["drill_runs_count"] == 1

    # Reset with explicit confirmation token + header succeeds
    reset_ok = client.post(
        "/api/academy/reset",
        json={"confirm": "RESET_ACADEMY"},
        headers={"X-Confirm-Reset": "true"},
    )
    assert reset_ok.status_code == 200
    assert client.get("/api/academy/overview").json()["drill_runs_count"] == 0
