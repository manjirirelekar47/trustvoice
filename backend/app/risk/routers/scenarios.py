"""Offline Scenario Mode endpoints (SP)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Query

from app.risk.engine import risk_engine
from app.risk.scenarios.catalog import list_scenarios

router = APIRouter(prefix="/api/risk/scenarios", tags=["risk-scenarios"])


@router.get("")
async def get_scenarios() -> dict[str, Any]:
    """List available offline demo scenarios."""
    return {"scenarios": list_scenarios()}


@router.post("/{scenario_id}/run")
async def run_scenario_endpoint(
    scenario_id: str,
    audio_enabled: bool = Query(default=False),
) -> dict[str, Any]:
    """Execute an offline scenario through the real RiskEngine."""
    try:
        return await risk_engine.run_scenario(scenario_id, audio_enabled=audio_enabled)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
