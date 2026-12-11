"""TrustVoice FastAPI entrypoint (MR owns; auto-discovers vertical routers)."""

from __future__ import annotations

import importlib
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.shared.config import settings
from app.shared.db import init_db

logger = logging.getLogger("trustvoice.main")


async def _default_on_start(update: Any, _context: Any) -> None:
    """Fallback Telegram /start handler until MR wires core.transports."""
    if getattr(update, "message", None):
        await update.message.reply_text("TrustVoice Trusted Circle bot is connected.")


async def _default_on_cb(update: Any, _context: Any) -> None:
    """Fallback Telegram callback handler until MR wires core.transports."""
    if getattr(update, "callback_query", None):
        await update.callback_query.answer("Hold handler not configured yet.")


def _resolve_telegram_handlers() -> tuple[Any, Any]:
    """Load MR's Telegram handlers if implemented, otherwise use safe defaults."""
    try:
        mod = importlib.import_module("app.core.transports.telegram_bot")
        return getattr(mod, "on_start", _default_on_start), getattr(mod, "on_cb", _default_on_cb)
    except ImportError:
        return _default_on_start, _default_on_cb


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Initialize SQLite WAL DB and optionally start PTB polling in-process."""
    init_db()
    app.state.ptb = None

    token = settings.TELEGRAM_BOT_TOKEN.strip()
    if settings.TV_TRANSPORT != "local" and token:
        try:
            from telegram.ext import Application, CallbackQueryHandler, CommandHandler

            on_start, on_cb = _resolve_telegram_handlers()
            ptb = Application.builder().token(token).build()
            ptb.add_handler(CommandHandler("start", on_start))
            ptb.add_handler(CallbackQueryHandler(on_cb, pattern=r"^cb:"))
            await ptb.initialize()
            await ptb.start()
            await ptb.updater.start_polling(drop_pending_updates=True)
            app.state.ptb = ptb
            logger.info("Telegram polling started inside FastAPI lifespan.")
        except Exception as exc:
            if settings.TV_TRANSPORT == "telegram":
                raise
            logger.warning("Telegram unavailable (%s); continuing with local transport.", exc)

    try:
        yield
    finally:
        ptb = getattr(app.state, "ptb", None)
        if ptb is not None:
            await ptb.updater.stop()
            await ptb.stop()
            await ptb.shutdown()


def discover_routers(app: FastAPI) -> list[str]:
    """Auto-discover and mount every `app/*/routers/*.py` exposing `router`."""
    mounted: list[str] = []
    app_dir = Path(__file__).resolve().parent
    for router_file in sorted(app_dir.glob("*/routers/*.py")):
        if router_file.name.startswith("_"):
            continue
        vertical = router_file.parent.parent.name
        if vertical == "shared":
            continue
        module_name = f"app.{vertical}.routers.{router_file.stem}"
        try:
            module = importlib.import_module(module_name)
        except ModuleNotFoundError as exc:
            if vertical != "core" and settings.TV_RISK_ENGINE == "mock":
                logger.warning("Skipping %s in mock mode (%s).", module_name, exc)
                continue
            raise
        router = getattr(module, "router", None)
        if router is not None:
            app.include_router(router)
            mounted.append(module_name)
    return mounted


def mount_frontend_dist(app: FastAPI) -> None:
    """Serve built `frontend/dist` SPA when present."""
    dist_dir = Path(__file__).resolve().parents[2] / "frontend" / "dist"
    index_file = dist_dir / "index.html"
    if not index_file.is_file():
        return

    assets_dir = dist_dir / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="frontend-assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa_fallback(full_path: str) -> FileResponse:
        if full_path.startswith(("api/", "ws/")):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (dist_dir / full_path).resolve()
        if full_path and candidate.is_file() and candidate.is_relative_to(dist_dir.resolve()):
            return FileResponse(candidate)
        return FileResponse(index_file)


def create_app() -> FastAPI:
    """Create and configure the unified TrustVoice FastAPI application."""
    application = FastAPI(
        title="TrustVoice API",
        version="0.1.0",
        lifespan=lifespan,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:8000",
            "http://127.0.0.1:8000",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    discover_routers(application)
    mount_frontend_dist(application)
    return application


app = create_app()
