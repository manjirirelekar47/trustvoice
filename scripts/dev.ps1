$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "backend"
$FrontendDir = Join-Path $RepoRoot "frontend"

$PythonExe = Join-Path $RepoRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $PythonExe)) {
    $PythonExe = "python"
}

$env:TV_RISK_ENGINE = "mock"
$env:TV_TRANSPORT = "local"
if (-not $env:TV_MODE) { $env:TV_MODE = "live" }

Write-Host "Starting TrustVoice FastAPI backend on http://localhost:8000 (TV_RISK_ENGINE=$env:TV_RISK_ENGINE, TV_TRANSPORT=$env:TV_TRANSPORT)..."
$BackendProc = Start-Process -FilePath $PythonExe `
    -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000" `
    -WorkingDirectory $BackendDir `
    -PassThru `
    -NoNewWindow

try {
    Write-Host "Starting TrustVoice Vite frontend on http://localhost:5173..."
    Push-Location $FrontendDir
    npm run dev
}
finally {
    Pop-Location -ErrorAction SilentlyContinue
    if ($BackendProc -and -not $BackendProc.HasExited) {
        Write-Host "Stopping FastAPI backend (PID $($BackendProc.Id))..."
        Stop-Process -Id $BackendProc.Id -Force -ErrorAction SilentlyContinue
    }
}
