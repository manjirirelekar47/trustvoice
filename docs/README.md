# TrustVoice Monorepo

**Verify the person, not just the voice.**

## Vertical Ownership
- **MR (Manjiri Relekar, `feat/core`):** Repo hygiene, `backend/app/main.py`, `backend/app/core/`, `frontend/src/app/`, `frontend/src/features/call/`, `demo/script.md`, `docs/`
- **SP (Samiksha Patil, `feat/risk`):** `backend/app/risk/`, `frontend/src/features/lab/`, `demo/audio/`, `demo/scenarios/`
- **SG (Samruddhi Gangane, `feat/academy`):** `backend/app/academy/`, `frontend/src/features/academy/`, `frontend/src/locales/{hi,mr}/`
- **FROZEN (requires MR + SP + SG approval after H1):** `contracts/`, `backend/app/shared/`, `frontend/src/shared/`

## Quick Start (Hour-0)
- Dev mode (FastAPI `:8000` mock engine + Vite `:5173`):
  ```powershell
  .\scripts\dev.ps1
  ```
- Single-process demo mode (`frontend/dist` served by FastAPI `:8000`, no `--reload`):
  ```powershell
  .\scripts\run_demo.ps1
  ```
- Standalone vertical backend servers:
  - SP: `uvicorn app.risk.devserver:app --port 8001`
  - SG: `uvicorn app.academy.devserver:app --port 8002`
