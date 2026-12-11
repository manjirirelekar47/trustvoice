"""Application configuration loaded from environment variables (FROZEN)."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime flags for switching vertical implementations and transport modes."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    TV_RISK_ENGINE: Literal["mock", "real"] = "mock"
    TV_TRANSPORT: Literal["sms", "local", "auto"] = "auto"
    TV_SMS_PROVIDER: Literal["twilio", "fast2sms", "msg91", "webhook"] = "twilio"
    TV_PUBLIC_BASE_URL: str = "http://localhost:8000"
    TV_MODE: Literal["live", "scenario"] = "live"
    TV_DEMO: bool = False
    TWILIO_ACCOUNT_SID: str = ""
    TWILIO_AUTH_TOKEN: str = ""
    TWILIO_FROM_NUMBER: str = ""
    SMS_API_KEY: str = ""
    SMS_SENDER_ID: str = "TRSTVC"
    SMS_TEMPLATE_ID: str = ""
    SMS_WEBHOOK_URL: str = ""
    SQLITE_PATH: str = "trustvoice.db"

    @field_validator("TV_DEMO", mode="before")
    @classmethod
    def _parse_demo_flag(cls, value: object) -> bool:
        if isinstance(value, bool):
            return value
        if isinstance(value, int):
            return value != 0
        if isinstance(value, str):
            return value.strip().lower() in {"1", "true", "yes", "on"}
        return False

    @property
    def circle_timeout_s(self) -> int:
        """Trusted Circle reply timeout in seconds (20s in demo mode, 60s normal)."""
        return 20 if self.TV_DEMO else 60

    @property
    def cooling_off_s(self) -> int:
        """Safety Hold cooling-off timer in seconds (30s in demo mode, 600s normal)."""
        return 30 if self.TV_DEMO else 600

    @property
    def sqlite_url(self) -> str:
        """Return SQLAlchemy SQLite connection URL."""
        path = Path(self.SQLITE_PATH)
        return f"sqlite:///{path.as_posix()}"


settings = Settings()
