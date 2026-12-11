"""WebSocket gateway `/ws/session/{session_id}` owned by MR (Sections 7 & 9.2)."""

from __future__ import annotations

import asyncio
import importlib
import json
import logging
import uuid
from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlmodel import Session, select

import app.shared.db as shared_db
from app.core.mocks.mock_risk_engine import MockRiskEngine, NoOpAuditLog
from app.core.models import CoreCodeword, CoreContact
from app.core.orchestration.hold_manager import HoldManager
from app.core.security import set_family_codeword, verify_family_codeword
from app.core.transports.auto_transport import AutoTransport
from app.core.transports.local_transport import LocalTransport
from app.core.transports.registry import (
    set_active_hold_manager,
    set_active_telegram_transport,
)
from app.core.transports.telegram_transport import TelegramTransport
from app.shared.config import settings
from app.shared.event_bus import EventBus, event_bus
from app.shared.interfaces import (
    AuditLog,
    CodewordResult,
    Contact,
    QuickCheckAnswers,
    RiskEngine,
    SessionMeta,
)

router = APIRouter(tags=["core-ws"])
logger = logging.getLogger("trustvoice.core.ws")


class GatewayRuntime:
    """Holds resolved RiskEngine, AuditLog, CircleTransport, and HoldManager for WS sessions."""

    def __init__(
        self,
        *,
        risk_engine: RiskEngine,
        audit_log: AuditLog,
        hold_manager: HoldManager,
        bus: EventBus = event_bus,
        session_factory: Callable[[], Session] | None = None,
    ) -> None:
        self.risk_engine = risk_engine
        self.audit_log = audit_log
        self.hold_manager = hold_manager
        self.bus = bus
        self.session_factory = session_factory or (lambda: Session(shared_db.engine))
        self.active_holds: dict[str, str] = {}

    def load_contacts(self) -> list[Contact]:
        """Load active Trusted Circle contacts ordered by escalation priority."""
        try:
            with self.session_factory() as db:
                rows = db.exec(
                    select(CoreContact)
                    .where(CoreContact.active == True)  # noqa: E712
                    .order_by(CoreContact.priority, CoreContact.created_at)
                ).all()
                return [
                    Contact(
                        id=row.id,
                        name=row.name,
                        relation=row.relation,
                        telegram_chat_id=row.telegram_chat_id,
                        priority=row.priority,
                    )
                    for row in rows
                ]
        except Exception:
            return []


_runtime: GatewayRuntime | None = None


def _resolve_audit_log() -> AuditLog:
    if settings.TV_RISK_ENGINE == "real":
        try:
            mod = importlib.import_module("app.risk.audit_log")
            singleton = getattr(mod, "audit_log", None)
            if singleton is not None:
                return singleton
            factory = getattr(mod, "create_audit_log", None)
            if callable(factory):
                return factory()
            cls = getattr(mod, "SQLiteAuditLog", None) or getattr(mod, "HashChainAuditLog", None)
            if cls is not None:
                return cls()
            raise RuntimeError("app.risk.audit_log did not expose audit_log or SQLiteAuditLog")
        except Exception as exc:
            logger.exception("Failed to resolve real AuditLog while TV_RISK_ENGINE=real: %s", exc)
            raise
    return NoOpAuditLog()


def _resolve_risk_engine(bus: EventBus, resolved_audit: AuditLog | None = None) -> RiskEngine:
    if settings.TV_RISK_ENGINE == "real":
        try:
            mod = importlib.import_module("app.risk.engine")
            singleton = getattr(mod, "risk_engine", None)
            if singleton is not None and getattr(singleton, "_bus", None) is bus:
                return singleton
            factory = getattr(mod, "create_risk_engine", None)
            if callable(factory):
                return factory(bus=bus)
            cls = getattr(mod, "RealRiskEngine", None) or getattr(mod, "RiskEngineImpl", None)
            if cls is not None:
                return cls(bus=bus, audit=resolved_audit)
            raise RuntimeError("app.risk.engine did not expose risk_engine or RealRiskEngine")
        except Exception as exc:
            logger.exception("Failed to resolve RealRiskEngine while TV_RISK_ENGINE=real: %s", exc)
            raise
    return MockRiskEngine(bus=bus)


def _ensure_demo_circle_seeded(sf: Callable[[], Session]) -> None:
    """Seed default Trusted Circle contacts and family codeword once in demo mode."""
    if not settings.TV_DEMO:
        return
    try:
        with sf() as db:
            has_contact = db.exec(select(CoreContact).limit(1)).first() is not None
            if not has_contact:
                db.add(CoreContact(id="c-demo-rohan", name="Rohan", relation="Son", priority=0))
                db.add(CoreContact(id="c-demo-priya", name="Priya", relation="Daughter", priority=1))
                db.commit()
            has_cw = db.get(CoreCodeword, "default") is not None
            if not has_cw:
                set_family_codeword(db, "mango-42")
    except Exception as exc:
        logger.debug("Skipping demo circle seed: %s", exc)


def build_gateway_runtime(
    *,
    bus: EventBus = event_bus,
    session_factory: Callable[[], Session] | None = None,
    ptb_app: Any | None = None,
    risk_engine: RiskEngine | None = None,
    audit_log: AuditLog | None = None,
    circle_timeout_s: float | None = None,
    cooling_off_s: float | None = None,
    scenario_step_delay_s: float | None = None,
) -> GatewayRuntime:
    """Create and register the active `GatewayRuntime` and `HoldManager`."""
    sf = session_factory or (lambda: Session(shared_db.engine))
    _ensure_demo_circle_seeded(sf)
    resolved_audit = audit_log or _resolve_audit_log()
    if risk_engine is None:
        if settings.TV_RISK_ENGINE == "mock" and scenario_step_delay_s is not None:
            risk_engine = MockRiskEngine(bus=bus, scenario_step_delay_s=scenario_step_delay_s)
        else:
            risk_engine = _resolve_risk_engine(bus, resolved_audit=resolved_audit)
    telegram = TelegramTransport(session_factory=sf, bot_app=ptb_app)
    local = LocalTransport(session_factory=sf)
    transport = AutoTransport(
        telegram=telegram,
        local=local,
        bus=bus,
        mode=settings.TV_TRANSPORT,
        session_factory=sf,
    )
    def _verify_codeword(attempt: Any) -> CodewordResult:
        if isinstance(attempt, dict):
            answer_text = attempt.get("answer_text")
            refused = bool(attempt.get("refused", False))
        else:
            answer_text = attempt if isinstance(attempt, str) else None
            refused = attempt is None
        with sf() as db:
            return verify_family_codeword(db, answer_text, refused=refused)

    hold_manager = HoldManager(
        transport,
        bus,
        resolved_audit,
        session_factory=sf,
        verify_codeword_fn=_verify_codeword,
        circle_timeout_s=circle_timeout_s,
        cooling_off_s=cooling_off_s,
    )
    set_active_hold_manager(hold_manager)
    set_active_telegram_transport(telegram)
    return GatewayRuntime(
        risk_engine=risk_engine,
        audit_log=resolved_audit,
        hold_manager=hold_manager,
        bus=bus,
        session_factory=sf,
    )


def get_gateway_runtime(ptb_app: Any | None = None) -> GatewayRuntime:
    """Return the singleton `GatewayRuntime`, initializing it lazily on first WS connection."""
    global _runtime
    if _runtime is None:
        _runtime = build_gateway_runtime(ptb_app=ptb_app)
    return _runtime


def set_gateway_runtime(runtime: GatewayRuntime | None) -> None:
    """Override or clear the singleton `GatewayRuntime` (used by tests)."""
    global _runtime
    _runtime = runtime
    set_active_hold_manager(runtime.hold_manager if runtime is not None else None)


async def _forward_bus_events(
    websocket: WebSocket,
    queue: asyncio.Queue[dict[str, Any]],
    session_id: str,
    runtime: GatewayRuntime,
) -> None:
    """Stream EventBus events to the WebSocket and auto-start Safety Hold when recommended."""
    try:
        while True:
            event = await queue.get()
            await websocket.send_json(event)

            if (
                event.get("type") == "risk.update"
                and event.get("hold_recommended") is True
                and session_id not in runtime.active_holds
            ):
                hold_id = f"hold-{session_id}-{uuid.uuid4().hex[:8]}"
                runtime.active_holds[session_id] = hold_id
                contacts = runtime.load_contacts()
                await runtime.hold_manager.start_hold(
                    hold_id=hold_id,
                    session_id=session_id,
                    risk_level=str(event.get("level", "high")),
                    contacts=contacts,
                )
    except asyncio.CancelledError:
        return


@router.websocket("/ws/session/{session_id}")
async def session_websocket(websocket: WebSocket, session_id: str) -> None:
    """Bidirectional WebSocket gateway for call audio, Quick Check, Safety Hold, and events."""
    await websocket.accept()
    ptb_app = getattr(websocket.app.state, "ptb", None)
    runtime = get_gateway_runtime(ptb_app=ptb_app)

    session_started = False
    session_ended = False
    frame_idx = 0

    async with runtime.bus.subscription(session_id) as queue:
        sender_task = asyncio.create_task(
            _forward_bus_events(websocket, queue, session_id, runtime)
        )
        try:
            while True:
                msg = await websocket.receive()
                if msg.get("type") == "websocket.disconnect":
                    break

                raw_bytes = msg.get("bytes")
                if raw_bytes is not None:
                    t_ms = frame_idx * 100
                    frame_idx += 1
                    await runtime.risk_engine.ingest_audio(session_id, raw_bytes, t_ms)
                    continue

                raw_text = msg.get("text")
                if raw_text is None:
                    continue

                data = json.loads(raw_text)
                msg_type = data.get("type")

                if msg_type == "session.start":
                    requested_mode = str(data.get("mode", settings.TV_MODE))
                    effective_mode = (
                        "scenario"
                        if settings.TV_MODE == "scenario" and requested_mode == "live"
                        else requested_mode
                    )
                    scenario_id = data.get("scenario_id")
                    if effective_mode == "scenario" and not scenario_id:
                        scenario_id = "digital_arrest"
                    meta = SessionMeta(
                        caller_number=data.get("caller_number"),
                        local_time=data.get("local_time"),
                        lang=data.get("lang", "en"),
                        scenario_id=scenario_id,
                    )
                    await runtime.risk_engine.start_session(session_id, effective_mode, meta)
                    session_started = True
                    await runtime.audit_log.append(
                        session_id,
                        "session.started",
                        {"mode": effective_mode, "scenario_id": scenario_id},
                    )

                elif msg_type == "audio.config":
                    frame_idx = 0

                elif msg_type == "quick.submit":
                    answers = QuickCheckAnswers.model_validate(data["answers"])
                    if not session_started:
                        await runtime.risk_engine.start_session(
                            session_id,
                            "quick",
                            SessionMeta(lang=data.get("lang", "en")),
                        )
                        session_started = True
                    await runtime.risk_engine.ingest_quick_check(session_id, answers)
                    await runtime.audit_log.append(
                        session_id,
                        "quick.submitted",
                        {"who": answers.who, "ask": answers.ask, "origin": answers.origin},
                    )

                elif msg_type == "hold.codeword_attempt":
                    hold_id = runtime.active_holds.get(session_id)
                    if hold_id is not None:
                        res = await runtime.hold_manager.submit_codeword(
                            hold_id,
                            answer_text=data.get("answer_text"),
                            refused=bool(data.get("refused", False)),
                        )
                        if res is not None:
                            codeword_result = str(res.get("codeword", "mismatch"))
                            await runtime.risk_engine.apply_codeword_result(
                                session_id, codeword_result
                            )

                elif msg_type == "hold.user_action":
                    action = str(data.get("action", ""))
                    await runtime.audit_log.append(
                        session_id,
                        "hold.user_action",
                        {"action": action},
                    )
                    if action == "end_call" and session_started and not session_ended:
                        await runtime.risk_engine.end_session(session_id)
                        session_ended = True

        except WebSocketDisconnect:
            pass
        finally:
            sender_task.cancel()
            try:
                await sender_task
            except asyncio.CancelledError:
                pass
            if session_started and not session_ended:
                await runtime.risk_engine.end_session(session_id)
            runtime.active_holds.pop(session_id, None)
