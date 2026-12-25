@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
set "GAUGE_EXIT=%ERRORLEVEL%"
if not "%GAUGE_EXIT%"=="0" pause
exit /b %GAUGE_EXIT%
