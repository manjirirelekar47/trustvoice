"""Frozen Python Protocols and Pydantic DTOs matching contracts/ws_messages.md."""

from __future__ import annotations

from typing import Any, Literal, Protocol, runtime_checkable

from pydantic import BaseModel, Field

RiskLevel = Literal["low", "caution", "high", "critical"]
HoldStatus = Literal[
    "none",
    "codeword",
    "awaiting_circle",
    "released",
    "confirmed_scam",
    "held_no_reply",
    "cooling_off",
    "handover",
]
SessionMode = Literal["live", "quick", "scenario"]
LangCode = Literal["en", "hi", "mr"]
CodewordResult = Literal["match", "mismatch", "refused"]


class SessionMeta(BaseModel):
    """Metadata provided when starting a call-screening session."""

    caller_number: str | None = None
    local_time: str | None = None
    lang: LangCode = "en"
    scenario_id: str | None = None


class QuickCheckAnswers(BaseModel):
    """4-tap Quick Check input mapped to taxonomy cues."""

    who: str
    ask: str
    behaviour: str | list[str]
    origin: str


class LaneScore(BaseModel):
    """Score and reliability pair emitted by each risk lane."""

    score: float = Field(ge=0.0, le=1.0)
    reliability: float = Field(ge=0.0, le=1.0)


class LanesSnapshot(BaseModel):
    """Per-lane outputs feeding uncertainty-aware fusion."""

    audio: LaneScore
    conversation: LaneScore
    context: LaneScore


class ReasonItem(BaseModel):
    """Taxonomy-keyed human-readable reason item."""

    code: str
    text_key: str


class StageInfo(BaseModel):
    """Script-Stage Tracker state."""

    script: str | None = None
    index: int = 0
    total: int = 4


class RiskUpdate(BaseModel):
    """Server->client `risk.update` WebSocket event."""

    type: Literal["risk.update"] = "risk.update"
    session_id: str
    t_ms: int
    level: RiskLevel
    score: float = Field(ge=0.0, le=1.0)
    confidence: float = Field(ge=0.0, le=1.0)
    lanes: LanesSnapshot
    reasons: list[ReasonItem] = Field(default_factory=list)
    stage: StageInfo = Field(default_factory=StageInfo)
    hold_recommended: bool = False


class TranscriptPartial(BaseModel):
    """Server->client `transcript.partial` event (UI only, never logged)."""

    type: Literal["transcript.partial"] = "transcript.partial"
    t_ms: int
    text: str
    lang: LangCode = "en"


class HoldStateEvent(BaseModel):
    """Server->client `hold.state` event."""

    type: Literal["hold.state"] = "hold.state"
    status: HoldStatus
    contact_current: str | None = None
    deadline_ts: int | None = None
    escalation_idx: int = 0


class AuditEntryEvent(BaseModel):
    """Server->client `audit.entry` event."""

    type: Literal["audit.entry"] = "audit.entry"
    seq: int
    event: str
    hash_prefix: str


class SystemModeEvent(BaseModel):
    """Server->client `system.mode` degradation or failover notice."""

    type: Literal["system.mode"] = "system.mode"
    fallback: str
    reason: str


class SessionSummary(BaseModel):
    """Final risk summary returned when a session ends."""

    session_id: str
    final_level: RiskLevel
    final_score: float = Field(ge=0.0, le=1.0)
    confidence: float = Field(ge=0.0, le=1.0)
    reasons: list[ReasonItem] = Field(default_factory=list)
    stage: StageInfo = Field(default_factory=StageInfo)


class VerifyResult(BaseModel):
    """Result returned by `AuditLog.verify()`."""

    valid: bool
    total_rows: int = 0
    first_broken_seq: int | None = None
    reason: str | None = None


class Contact(BaseModel):
    """Trusted Circle emergency contact."""

    id: str
    name: str
    relation: str | None = None
    telegram_chat_id: str | None = None
    priority: int = 0


@runtime_checkable
class RiskEngine(Protocol):
    """Implemented by SP (`app/risk`), mocked by MR (`app/core/mocks`)."""

    async def start_session(self, session_id: str, mode: str, meta: SessionMeta) -> None: ...

    async def ingest_audio(self, session_id: str, pcm16: bytes, t_ms: int) -> None: ...

    async def ingest_quick_check(self, session_id: str, answers: QuickCheckAnswers) -> None: ...

    async def apply_codeword_result(self, session_id: str, result: str) -> None: ...

    async def end_session(self, session_id: str) -> SessionSummary: ...


@runtime_checkable
class AuditLog(Protocol):
    """SHA-256 hash-chained audit log implemented by SP, no-op stub for MR."""

    async def append(self, session_id: str, event: str, payload: dict[str, Any]) -> None: ...

    async def verify(self) -> VerifyResult: ...


@runtime_checkable
class CircleTransport(Protocol):
    """Trusted Circle notification transport owned by MR (Telegram or local)."""

    async def send_prompt(self, hold_id: str, contact: Contact, text_key: str) -> None: ...
