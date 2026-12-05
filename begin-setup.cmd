@echo off
rem Double-click to set up Nexus. Runs begin-setup.ps1 for this window only (no policy change).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0begin-setup.ps1" %*
echo.
pause
