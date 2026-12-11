"""Academy vertical health endpoint (SG)."""

from fastapi import APIRouter

router = APIRouter(prefix="/api/academy", tags=["academy"])


@router.get("/health")
async def academy_health() -> dict[str, str]:
    """Return academy vertical health."""
    return {"status": "ok", "vertical": "academy"}
