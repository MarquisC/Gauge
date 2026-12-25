@echo off
setlocal
pushd "%~dp0"
if not "%~1"=="" goto npm_check
if not exist "%LOCALAPPDATA%\Programs\Gauge Desktop\uninstall.ps1" goto npm_check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%LOCALAPPDATA%\Programs\Gauge Desktop\uninstall.ps1"
goto finish
:npm_check
call npm --version >nul 2>&1
if not errorlevel 1 goto use_npm
where mise >nul 2>&1
if errorlevel 1 goto no_node
mise exec node@24.24.0 -- npm run desktop:uninstall -- %*
goto finish
:use_npm
call npm run desktop:uninstall -- %*
goto finish
:no_node
echo Node.js is required for this command. You can also uninstall Gauge Desktop from Windows Installed Apps.
popd
pause
exit /b 1
:finish
set "GAUGE_EXIT=%ERRORLEVEL%"
popd
if not "%GAUGE_EXIT%"=="0" pause
exit /b %GAUGE_EXIT%
