"""Core vertical health endpoint (MR)."""

from fastapi import APIRouter

from app.shared.config import settings

router = APIRouter(prefix="/api/core", tags=["core"])


@router.get("/health")
async def core_health() -> dict[str, str | bool]:
    """Return core gateway health and active feature flags."""
    return {
        "status": "ok",
        "vertical": "core",
        "risk_engine": settings.TV_RISK_ENGINE,
        "transport": settings.TV_TRANSPORT,
        "mode": settings.TV_MODE,
        "demo": settings.TV_DEMO,
    }
