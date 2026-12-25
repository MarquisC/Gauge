@echo off
setlocal
pushd "%~dp0"
call npm --version >nul 2>&1
if not errorlevel 1 goto use_npm
where mise >nul 2>&1
if errorlevel 1 goto no_node
set "GAUGE_NODE_MODE=mise"
goto install
:use_npm
set "GAUGE_NODE_MODE=npm"
:install
call :run_npm ci
if errorlevel 1 goto failed
call :run_npm run desktop:install -- %*
if errorlevel 1 goto failed
popd
exit /b 0
:no_node
echo Install Node.js 22.12 or later, then run this script again.
set "GAUGE_EXIT=1"
goto show_error
:failed
set "GAUGE_EXIT=%ERRORLEVEL%"
:show_error
popd
pause
exit /b %GAUGE_EXIT%
:run_npm
if "%GAUGE_NODE_MODE%"=="mise" goto run_mise
call npm %*
exit /b %ERRORLEVEL%
:run_mise
mise exec node@24.24.0 -- npm %*
exit /b %ERRORLEVEL%
