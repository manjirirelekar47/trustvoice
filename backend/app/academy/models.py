"""Academy SQLModel tables (`acad_*`) owned by SG."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlmodel import Field, SQLModel


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


class AcadQuizAttempt(SQLModel, table=True):
    """Persisted Scam Drill Academy quiz round attempt."""

    __tablename__ = "acad_quiz_attempts"

    id: int | None = Field(default=None, primary_key=True)
    lang: str = Field(default="en", max_length=8)
    question_ids_json: str = Field(default="[]")
    correct_count: int = Field(default=0)
    total_count: int = Field(default=5)
    score_pct: int = Field(default=0)
    missed_cues_json: str = Field(default="[]")
    created_at: datetime = Field(default_factory=_utc_now)


class AcadDrillRun(SQLModel, table=True):
    """Persisted Scam Drill Academy call/SMS simulation run."""

    __tablename__ = "acad_drill_runs"

    id: int | None = Field(default=None, primary_key=True)
    drill_id: str = Field(index=True, max_length=64)
    channel: str = Field(max_length=16)
    difficulty: int = Field(default=1)
    action_id: str = Field(max_length=64)
    paused: bool = Field(default=False)
    time_to_verify_ms: int = Field(default=0)
    flags_spotted_json: str = Field(default="[]")
    flags_missed_json: str = Field(default="[]")
    paid_or_shared_otp: bool = Field(default=False)
    verified_separate_channel: bool = Field(default=False)
    score: int = Field(default=0)
    lang: str = Field(default="en", max_length=8)
    created_at: datetime = Field(default_factory=_utc_now)
