"""Tests for TelegramTransport, LocalTransport, AutoTransport, and /api/core/family/*."""

from __future__ import annotations

import asyncio
from collections.abc import Generator
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlmodel import Session, SQLModel, create_engine

import app.core.models  # noqa: F401
from app.core.mocks.mock_risk_engine import NoOpAuditLog
from app.core.models import CoreContact
from app.core.orchestration.hold_manager import HoldManager
from app.core.security import create_invite
from app.core.transports.auto_transport import AutoTransport
from app.core.transports.local_transport import LocalTransport
from app.core.transports.registry import set_active_hold_manager
from app.core.transports.telegram_transport import PROMPT_TEXT, TelegramTransport
from app.main import app
from app.shared.db import get_session
from app.shared.event_bus import EventBus
from app.shared.interfaces import Contact


@pytest.fixture()
def session_factory(tmp_path) -> Generator:
    db_file = tmp_path / "test_transports.db"
    test_engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )

    @event.listens_for(test_engine, "connect")
    def _wal_fk(conn, _rec) -> None:
        cur = conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL;")
        cur.execute("PRAGMA foreign_keys=ON;")
        cur.close()

    SQLModel.metadata.create_all(test_engine)
    yield lambda: Session(test_engine)
    test_engine.dispose()


@pytest.mark.anyio
async def test_local_transport_and_family_sim_reply_flow(session_factory) -> None:
    bus = EventBus()
    audit = NoOpAuditLog()
    local = LocalTransport(session_factory=session_factory, ttl_seconds=60)

    with session_factory() as db:
        contact = CoreContact(id="c-fam-1", name="Aarav", relation="Son", priority=0)
        db.add(contact)
        db.commit()

    manager = HoldManager(
        local,
        bus,
        audit,
        session_factory=session_factory,
        verify_codeword_fn=lambda _a: "mismatch",
        circle_timeout_s=5.0,
        cooling_off_s=5.0,
    )
    set_active_hold_manager(manager)

    def _override_session():
        with session_factory() as db:
            yield db

    app.dependency_overrides[get_session] = _override_session
    try:
        async with bus.subscription("sess-fam") as q:
            await manager.start_hold(
                hold_id="hold-fam",
                session_id="sess-fam",
                risk_level="high",
                contacts=[Contact(id="c-fam-1", name="Aarav", priority=0)],
            )
            assert (await q.get())["status"] == "codeword"

            await manager.submit_codeword("hold-fam", answer_text="wrong")
            ev_await = await q.get()
            assert ev_await["status"] == "awaiting_circle"

            client = TestClient(app)
            pending_resp = client.get("/api/core/family/pending")
            assert pending_resp.status_code == 200
            prompts = pending_resp.json()
            assert len(prompts) == 1
            assert prompts[0]["hold_id"] == "hold-fam"
            assert prompts[0]["contact_name"] == "Aarav"
            assert prompts[0]["text"] == PROMPT_TEXT
            yes_tok = prompts[0]["yes_token"]
            no_tok = prompts[0]["no_token"]
            assert yes_tok.startswith("cb:")
            assert no_tok.startswith("cb:")

            reply_resp = client.post("/api/core/family/reply", json={"token": yes_tok})
            assert reply_resp.status_code == 200
            assert reply_resp.json() == {
                "accepted": True,
                "hold_id": "hold-fam",
                "contact_id": "c-fam-1",
                "action": "yes",
            }

            ev_rel = await q.get()
            assert ev_rel["status"] == "released"

            # Replay and sibling token must both be rejected
            assert client.post("/api/core/family/reply", json={"token": yes_tok}).status_code == 409
            assert client.post("/api/core/family/reply", json={"token": no_tok}).status_code == 409
            assert client.get("/api/core/family/pending").json() == []
    finally:
        set_active_hold_manager(None)
        app.dependency_overrides.clear()
        await manager.close()


@pytest.mark.anyio
async def test_auto_transport_failover_on_telegram_error_and_timeout(session_factory) -> None:
    bus = EventBus()
    local = LocalTransport(session_factory=session_factory, ttl_seconds=60)

    class FailingTelegram(TelegramTransport):
        async def send_prompt(self, hold_id: str, contact: Contact, text_key: str) -> None:
            raise ConnectionError("Telegram unreachable")

    class HangingTelegram(TelegramTransport):
        async def send_prompt(self, hold_id: str, contact: Contact, text_key: str) -> None:
            await asyncio.sleep(5.0)

    # Default timeout must be 3.0s
    default_auto = AutoTransport(local=local, bus=bus, mode="auto", session_factory=session_factory)
    assert default_auto._telegram_timeout_s == 3.0

    # 1. Immediate error failover
    auto_err = AutoTransport(
        telegram=FailingTelegram(token="dummy", session_factory=session_factory),
        local=local,
        bus=bus,
        mode="auto",
        telegram_timeout_s=0.05,
        session_factory=session_factory,
    )
    async with bus.subscription("hold-auto-1") as q:
        await auto_err.send_prompt(
            "hold-auto-1",
            Contact(id="c1", name="Aarav", telegram_chat_id="12345", priority=0),
            "circle.prompt",
        )
        mode_evt = await q.get()
        assert mode_evt == {
            "type": "system.mode",
            "fallback": "local_simulator",
            "reason": "telegram_offline",
        }

    # 2. Timeout failover
    auto_slow = AutoTransport(
        telegram=HangingTelegram(token="dummy", session_factory=session_factory),
        local=local,
        bus=bus,
        mode="auto",
        telegram_timeout_s=0.05,
        session_factory=session_factory,
    )
    async with bus.subscription("hold-auto-2") as q2:
        await auto_slow.send_prompt(
            "hold-auto-2",
            Contact(id="c2", name="Meera", telegram_chat_id="67890", priority=1),
            "circle.prompt",
        )
        mode_evt2 = await q2.get()
        assert mode_evt2["fallback"] == "local_simulator"
        assert mode_evt2["reason"] == "telegram_offline"

    # Both failed-over holds must have pending tokens in LocalTransport DB
    def _override_session():
        with session_factory() as db:
            yield db

    app.dependency_overrides[get_session] = _override_session
    try:
        pending = TestClient(app).get("/api/core/family/pending").json()
        hold_ids = {p["hold_id"] for p in pending}
        assert {"hold-auto-1", "hold-auto-2"}.issubset(hold_ids)
    finally:
        app.dependency_overrides.clear()


@pytest.mark.anyio
async def test_telegram_transport_start_invite_send_and_callback(
    session_factory, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Verify start() / stop() lifecycle uses initialize/start/updater.start_polling, never run_polling
    mock_updater = SimpleNamespace(
        start_polling=AsyncMock(),
        stop=AsyncMock(),
    )
    mock_bot = SimpleNamespace(send_message=AsyncMock())
    mock_app = SimpleNamespace(
        bot=mock_bot,
        updater=mock_updater,
        add_handler=lambda _h: None,
        initialize=AsyncMock(),
        start=AsyncMock(),
        stop=AsyncMock(),
        shutdown=AsyncMock(),
        run_polling=lambda **_kw: (_ for _ in ()).throw(AssertionError("run_polling must never be called")),
    )

    class _FakeBuilder:
        def token(self, _tok: str):
            return self

        def build(self):
            return mock_app

    import telegram.ext

    monkeypatch.setattr(telegram.ext.Application, "builder", staticmethod(lambda: _FakeBuilder()))

    bus = EventBus()
    audit = NoOpAuditLog()
    tg = TelegramTransport(token="123:ABC", session_factory=session_factory, ttl_seconds=60)
    await tg.start()
    mock_app.initialize.assert_awaited_once()
    mock_app.start.assert_awaited_once()
    mock_updater.start_polling.assert_awaited_once_with(drop_pending_updates=True)

    # /start <invite_code> binds chat_id
    with session_factory() as db:
        c = CoreContact(id="c-tg-1", name="Rohan", relation="Brother", priority=0)
        db.add(c)
        db.commit()
        inv = create_invite(db, contact_id="c-tg-1", ttl_seconds=300)

    reply_msg = AsyncMock()
    start_update = SimpleNamespace(
        message=SimpleNamespace(text=f"/start {inv.invite_code}", reply_text=reply_msg),
        effective_chat=SimpleNamespace(id=555123),
    )
    await tg.on_start(start_update, SimpleNamespace(args=[inv.invite_code]))
    reply_msg.assert_awaited_once()

    with session_factory() as db:
        bound = db.get(CoreContact, "c-tg-1")
        assert bound is not None and bound.telegram_chat_id == "555123"

    # send_prompt + callback forwarding to HoldManager
    manager = HoldManager(
        tg,
        bus,
        audit,
        session_factory=session_factory,
        verify_codeword_fn=lambda _a: "mismatch",
        circle_timeout_s=5.0,
        cooling_off_s=0.05,
    )
    set_active_hold_manager(manager)
    try:
        async with bus.subscription("sess-tg") as q:
            await manager.start_hold(
                hold_id="hold-tg",
                session_id="sess-tg",
                risk_level="high",
                contacts=[Contact(id="c-tg-1", name="Rohan", telegram_chat_id="555123", priority=0)],
            )
            assert (await q.get())["status"] == "codeword"

            await manager.submit_codeword("hold-tg", answer_text="wrong")
            assert (await q.get())["status"] == "awaiting_circle"

            mock_bot.send_message.assert_awaited_once()
            call_kwargs = mock_bot.send_message.call_args.kwargs
            assert call_kwargs["chat_id"] == "555123"
            assert call_kwargs["text"] == PROMPT_TEXT
            buttons = call_kwargs["reply_markup"].inline_keyboard[0]
            assert [b.text for b in buttons] == ["Yes, it's me", "Not me"]
            no_cb_data = buttons[1].callback_data
            assert no_cb_data.startswith("cb:") and len(no_cb_data.encode("utf-8")) <= 64

            # Press [Not me]
            cb_answer = AsyncMock()
            cb_edit = AsyncMock()
            cb_update = SimpleNamespace(
                callback_query=SimpleNamespace(
                    data=no_cb_data,
                    answer=cb_answer,
                    edit_message_reply_markup=cb_edit,
                )
            )
            await tg.on_cb(cb_update, SimpleNamespace())
            cb_answer.assert_awaited_once()
            assert (await q.get())["status"] == "confirmed_scam"
            assert (await q.get())["status"] == "cooling_off"
    finally:
        set_active_hold_manager(None)
        await manager.close()
        await tg.stop()
        mock_updater.stop.assert_awaited_once()
        mock_app.stop.assert_awaited_once()
        mock_app.shutdown.assert_awaited_once()
