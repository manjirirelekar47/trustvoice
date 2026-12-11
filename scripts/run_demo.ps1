$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "backend"
$FrontendDir = Join-Path $RepoRoot "frontend"

$PythonExe = Join-Path $RepoRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $PythonExe)) {
    $PythonExe = "python"
}

Write-Host "Building frontend/dist..."
Push-Location $FrontendDir
try {
    npm run build
}
finally {
    Pop-Location
}

Write-Host "Starting single-process TrustVoice server on http://localhost:8000 (no --reload, 1 worker)..."
Push-Location $BackendDir
try {
    & $PythonExe -m uvicorn app.main:app --host 0.0.0.0 --port 8000
}
finally {
    Pop-Location
}
