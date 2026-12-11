"""Telegram Trusted Circle transport using python-telegram-bot async lifecycle (MR)."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any, Literal

from sqlalchemy import update as sa_update
from sqlmodel import Session

from app.core.models import CoreCallback
from app.core.security import (
    consume_callback_token,
    consume_invite,
    create_callback_token,
    format_callback_data,
)
from app.core.transports.registry import get_active_hold_manager
from app.shared.config import settings
from app.shared.db import engine
from app.shared.interfaces import Contact

PROMPT_TEXT = "Is someone asking Mom for money in your name?"


class TelegramTransport:
    """Trusted Circle CircleTransport backed by python-telegram-bot."""

    def __init__(
        self,
        *,
        token: str | None = None,
        hold_manager_getter: Callable[[], Any] | None = None,
        session_factory: Callable[[], Session] | None = None,
        ttl_seconds: int | None = None,
        bot_app: Any | None = None,
    ) -> None:
        self._token = (settings.TELEGRAM_BOT_TOKEN if token is None else token).strip()
        self._hold_manager_getter = hold_manager_getter or get_active_hold_manager
        self._session_factory = session_factory or (lambda: Session(engine))
        self._ttl_seconds = settings.circle_timeout_s if ttl_seconds is None else ttl_seconds
        self._app = bot_app

    @property
    def app(self) -> Any | None:
        return self._app

    def attach_app(self, bot_app: Any) -> None:
        """Attach an already-running PTB Application (e.g. from FastAPI lifespan)."""
        self._app = bot_app

    async def start(self) -> None:
        """Start PTB polling non-blockingly inside an existing asyncio loop."""
        if not self._token:
            raise RuntimeError("TELEGRAM_BOT_TOKEN is not configured")

        from telegram.ext import Application, CallbackQueryHandler, CommandHandler

        ptb = Application.builder().token(self._token).build()
        ptb.add_handler(CommandHandler("start", self.on_start))
        ptb.add_handler(CallbackQueryHandler(self.on_cb, pattern=r"^cb:"))
        await ptb.initialize()
        await ptb.start()
        await ptb.updater.start_polling(drop_pending_updates=True)
        self._app = ptb

    async def stop(self) -> None:
        """Gracefully stop PTB polling and shut down the Application."""
        if self._app is None:
            return
        ptb = self._app
        self._app = None
        await ptb.updater.stop()
        await ptb.stop()
        await ptb.shutdown()

    async def on_start(self, update: Any, context: Any) -> None:
        """Bind `chat_id` to `core_contacts` via `/start <invite_code>`."""
        message = getattr(update, "message", None)
        chat = getattr(update, "effective_chat", None)
        if message is None or chat is None:
            return

        args = getattr(context, "args", None) or []
        invite_code = args[0].strip() if args else ""
        if not invite_code and getattr(message, "text", None):
            parts = str(message.text).split(maxsplit=1)
            if len(parts) == 2:
                invite_code = parts[1].strip()

        if not invite_code:
            await message.reply_text(
                "Welcome to TrustVoice. Use the invite link shared by your family to connect."
            )
            return

        with self._session_factory() as db:
            contact = consume_invite(
                db,
                invite_code=invite_code,
                telegram_chat_id=str(chat.id),
            )

        if contact is None:
            await message.reply_text("Invite code is invalid, expired, or already used.")
            return

        await message.reply_text(
            f"Connected as Trusted Circle contact for {contact.name}."
        )

    async def on_cb(self, update: Any, _context: Any) -> None:
        """Atomically consume `cb:<token>` and forward reply to `HoldManager`."""
        query = getattr(update, "callback_query", None)
        if query is None or not getattr(query, "data", None):
            return

        hold_id: str | None = None
        contact_id: str | None = None
        action: str | None = None
        with self._session_factory() as db:
            consumed = consume_callback_token(db, str(query.data))
            if consumed is not None:
                hold_id = consumed.hold_id
                contact_id = consumed.contact_id
                action = consumed.action
                db.exec(
                    sa_update(CoreCallback)
                    .where(
                        CoreCallback.hold_id == hold_id,
                        CoreCallback.contact_id == contact_id,
                        CoreCallback.used == 0,
                    )
                    .values(used=1)
                )
                db.commit()

        if hold_id is None or contact_id is None or action is None:
            await query.answer("Button expired, already used, or hold is closed.", show_alert=True)
            return

        manager = self._hold_manager_getter()
        accepted = False
        if manager is not None and action in {"yes", "no"}:
            reply: Literal["yes", "no"] = "yes" if action == "yes" else "no"
            expected_idx = _resolve_contact_idx(manager, hold_id, contact_id)
            accepted = await manager.submit_circle_reply(
                hold_id,
                reply=reply,
                expected_idx=expected_idx,
                token_valid=True,
                contact_id=contact_id,
            )

        if accepted:
            ack = (
                "Confirmed: thank you."
                if action == "yes"
                else "Marked as NOT you. Safety Hold escalated."
            )
        else:
            ack = "Hold already updated or timed out."

        await query.answer(ack)
        edit_markup = getattr(query, "edit_message_reply_markup", None)
        if callable(edit_markup):
            try:
                await edit_markup(reply_markup=None)
            except Exception:
                pass

    async def send_prompt(self, hold_id: str, contact: Contact, text_key: str) -> None:
        """Send minimal verification message with single-use `[Yes, it's me]` / `[Not me]` buttons."""
        _ = text_key
        if self._app is None:
            raise RuntimeError("TelegramTransport is not started")
        if not contact.telegram_chat_id:
            raise ValueError(f"Contact {contact.id} has no telegram_chat_id")

        from telegram import InlineKeyboardButton, InlineKeyboardMarkup

        with self._session_factory() as db:
            yes_token = create_callback_token(
                db,
                hold_id=hold_id,
                contact_id=contact.id,
                action="yes",
                ttl_seconds=self._ttl_seconds,
            )
            no_token = create_callback_token(
                db,
                hold_id=hold_id,
                contact_id=contact.id,
                action="no",
                ttl_seconds=self._ttl_seconds,
            )

        markup = InlineKeyboardMarkup(
            [
                [
                    InlineKeyboardButton("Yes, it's me", callback_data=format_callback_data(yes_token)),
                    InlineKeyboardButton("Not me", callback_data=format_callback_data(no_token)),
                ]
            ]
        )

        try:
            await self._app.bot.send_message(
                chat_id=contact.telegram_chat_id,
                text=PROMPT_TEXT,
                reply_markup=markup,
            )
        except Exception:
            with self._session_factory() as db:
                db.exec(
                    sa_update(CoreCallback)
                    .where(CoreCallback.token.in_([yes_token, no_token]))  # type: ignore[attr-defined]
                    .values(used=1)
                )
                db.commit()
            raise


def _resolve_contact_idx(manager: Any, hold_id: str, contact_id: str) -> int | None:
    meta = getattr(manager, "_meta", {}).get(hold_id)
    if not meta:
        return None
    for idx, item in enumerate(meta.get("contacts", [])):
        if item.get("id") == contact_id:
            return idx
    return None
