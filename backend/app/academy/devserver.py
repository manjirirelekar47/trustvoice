"""Standalone FastAPI dev server for SG (`uvicorn app.academy.devserver:app --port 8002`)."""

from __future__ import annotations

import importlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI

from app.shared.db import init_db


@asynccontextmanager
async def _lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
    yield


def create_dev_app() -> FastAPI:
    """Create a standalone FastAPI app mounting only `app.academy.routers.*`."""
    dev_app = FastAPI(title="TrustVoice Academy DevServer", version="0.1.0", lifespan=_lifespan)
    routers_dir = Path(__file__).resolve().parent / "routers"
    for router_file in sorted(routers_dir.glob("*.py")):
        if router_file.name.startswith("_"):
            continue
        mod = importlib.import_module(f"app.academy.routers.{router_file.stem}")
        router = getattr(mod, "router", None)
        if router is not None:
            dev_app.include_router(router)
    return dev_app


app = create_dev_app()
