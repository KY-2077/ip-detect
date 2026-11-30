@echo off
echo [IP Detect] Checking local server on port 3876...
set "FOUND=0"
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3876 " ^| findstr "LISTENING"') do (
  set "FOUND=1"
  echo [IP Detect] Stopping process PID=%%a ...
  taskkill /PID %%a /T /F >nul 2>&1
)
if "%FOUND%"=="1" (
  echo [IP Detect] Background server stopped cleanly.
) else (
  echo [IP Detect] No running server found on port 3876.
)
pause
