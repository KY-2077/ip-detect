@echo off
cd /d "%~dp0"

if not exist "server\dist\index.js" (
  echo [IP Detect] ERROR: server\dist\index.js not found. Please run "npm run build" first.
  pause
  exit /b 1
)

echo [IP Detect] Starting background server...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "$root = '%~dp0'.TrimEnd('\');" ^
  "$log = Join-Path $root 'server-start.log';" ^
  "$already = $false;" ^
  "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3876/api/sites' -TimeoutSec 1; if ($r.StatusCode -eq 200) { $already = $true } } catch {};" ^
  "if (-not $already) {" ^
  "  Start-Process -FilePath 'node' -ArgumentList 'server\dist\index.js' -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardError $log;" ^
  "  $ok = $false;" ^
  "  for ($i = 0; $i -lt 30; $i++) {" ^
  "    Start-Sleep -Milliseconds 400;" ^
  "    try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3876/api/sites' -TimeoutSec 1; if ($r.StatusCode -eq 200) { $ok = $true; break } } catch {}" ^
  "  }" ^
  "  if (-not $ok) {" ^
  "    Write-Host '[IP Detect] Server failed to start:' -ForegroundColor Red;" ^
  "    if (Test-Path $log) { Get-Content $log };" ^
  "    exit 1" ^
  "  }" ^
  "}" ^
  "$edge = @(\"${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe\", \"$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe\") | Where-Object { Test-Path $_ } | Select-Object -First 1;" ^
  "if ($edge) { Start-Process $edge -ArgumentList '--proxy-bypass-list=<-loopback>', '--app=http://127.0.0.1:3876' } else { Start-Process 'http://127.0.0.1:3876' };" ^
  "exit 0"

if errorlevel 1 (
  echo.
  echo [IP Detect] Startup failed. Press any key to close...
  pause >nul
  exit /b 1
)
exit /b 0
