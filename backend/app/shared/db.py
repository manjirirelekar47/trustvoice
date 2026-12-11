"""SQLite WAL database engine and metadata initialization (FROZEN)."""

from __future__ import annotations

import importlib
from collections.abc import Generator
from pathlib import Path

from sqlalchemy import event
from sqlalchemy.engine import Engine
from sqlmodel import Session, SQLModel, create_engine

from app.shared.config import settings

engine: Engine = create_engine(
    settings.sqlite_url,
    connect_args={"check_same_thread": False},
    echo=False,
)


@event.listens_for(engine, "connect")
def _configure_sqlite_wal(dbapi_connection: object, _connection_record: object) -> None:
    """Enable WAL mode and foreign keys on every SQLite connection."""
    cursor = dbapi_connection.cursor()  # type: ignore[attr-defined]
    cursor.execute("PRAGMA journal_mode=WAL;")
    cursor.execute("PRAGMA synchronous=NORMAL;")
    cursor.execute("PRAGMA foreign_keys=ON;")
    cursor.close()


def collect_vertical_models() -> None:
    """Import every `app.<vertical>.models` module so SQLModel metadata is populated."""
    app_dir = Path(__file__).resolve().parents[1]
    for models_file in sorted(app_dir.glob("*/models.py")):
        vertical = models_file.parent.name
        if vertical == "shared":
            continue
        importlib.import_module(f"app.{vertical}.models")


def init_db() -> None:
    """Discover all vertical models, create missing SQLite tables, and migrate SMS columns."""
    collect_vertical_models()
    SQLModel.metadata.create_all(engine)
    with engine.begin() as conn:
        cols = {
            row[1]
            for row in conn.exec_driver_sql("PRAGMA table_info(core_contacts)").fetchall()
        }
        if cols and "phone_number" not in cols:
            conn.exec_driver_sql("ALTER TABLE core_contacts ADD COLUMN phone_number TEXT")


def get_session() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a SQLModel session."""
    with Session(engine) as session:
        yield session
