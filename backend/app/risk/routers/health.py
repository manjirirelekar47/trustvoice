"""Risk vertical health endpoint (SP)."""

from fastapi import APIRouter

router = APIRouter(prefix="/api/risk", tags=["risk"])


@router.get("/health")
async def risk_health() -> dict[str, str]:
    """Return risk engine vertical health."""
    return {"status": "ok", "vertical": "risk"}
