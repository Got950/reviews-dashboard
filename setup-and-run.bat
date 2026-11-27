@echo off
setlocal EnableExtensions EnableDelayedExpansion

rem =============================================================================
rem  Azzurro Review Insights — one-click local setup + run (Windows)
rem  Double-click this file, or run:  setup-and-run.bat
rem =============================================================================

cd /d "%~dp0"

set "APP_URL=http://localhost:3000/overview"
set "DB_URL=postgresql://azzurro:azzurro@localhost:5432/azzurro_reviews"
set "ERR=0"

echo.
echo ============================================================
echo   Azzurro Review Insights — automatic setup
echo ============================================================
echo.
echo Working directory:
echo   %CD%
echo.

rem ----- Node.js -----
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js was not found on PATH.
  echo         Install Node.js 20+ from https://nodejs.org/ then re-run this file.
  set "ERR=1"
  goto :fail
)
for /f "tokens=*" %%v in ('node -v') do set "NODE_VER=%%v"
echo [OK] Node.js %NODE_VER%

rem ----- pnpm (via corepack, then global fallback) -----
where pnpm >nul 2>nul
if errorlevel 1 (
  echo [..] pnpm not found — trying Corepack...
  where corepack >nul 2>nul
  if not errorlevel 1 (
    call corepack enable >nul 2>nul
    call corepack prepare pnpm@10.15.1 --activate >nul 2>nul
  )
)
where pnpm >nul 2>nul
if errorlevel 1 (
  echo [..] Corepack did not provide pnpm — installing with npm...
  call npm install -g pnpm@10.15.1
)
where pnpm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Could not install pnpm. Install it manually: npm install -g pnpm
  set "ERR=1"
  goto :fail
)
for /f "tokens=*" %%v in ('pnpm -v') do set "PNPM_VER=%%v"
echo [OK] pnpm %PNPM_VER%

rem ----- Docker -----
where docker >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Docker was not found on PATH.
  echo         Install Docker Desktop, start it, then re-run this file.
  set "ERR=1"
  goto :fail
)
docker info >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Docker is installed but not running.
  echo         Start Docker Desktop, wait until it is ready, then re-run.
  set "ERR=1"
  goto :fail
)
echo [OK] Docker is available

rem ----- .env.local -----
if not exist ".env.local" (
  if exist ".env.example" (
    copy /Y ".env.example" ".env.local" >nul
    echo [OK] Created .env.local from .env.example
  ) else (
    echo [ERROR] .env.example is missing — cannot create .env.local
    set "ERR=1"
    goto :fail
  )
) else (
  echo [OK] .env.local already exists
)

rem Ensure DATABASE_URL points at docker-compose Postgres
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\set-database-url.ps1" -EnvFile "%CD%\.env.local" -DatabaseUrl "%DB_URL%"
if errorlevel 1 (
  echo [WARN] Could not rewrite DATABASE_URL automatically — check .env.local manually.
) else (
  echo [OK] DATABASE_URL set to docker-compose default
)

rem ----- Postgres -----
echo.
echo [..] Starting Postgres with docker compose...
docker compose up -d
if errorlevel 1 (
  echo [ERROR] docker compose up failed.
  set "ERR=1"
  goto :fail
)

echo [..] Waiting for Postgres to become healthy...
set "READY=0"
for /l %%i in (1,1,60) do (
  docker compose exec -T postgres pg_isready -U azzurro -d azzurro_reviews >nul 2>nul
  if not errorlevel 1 (
    set "READY=1"
    goto :pg_ready
  )
  timeout /t 2 /nobreak >nul
)
:pg_ready
if "!READY!"=="0" (
  echo [ERROR] Postgres did not become ready in time.
  echo         Check: docker compose ps
  set "ERR=1"
  goto :fail
)
echo [OK] Postgres is ready

rem ----- Install deps -----
echo.
echo [..] pnpm install (this can take a few minutes on first run)...
call pnpm install
if errorlevel 1 (
  echo [ERROR] pnpm install failed.
  set "ERR=1"
  goto :fail
)
echo [OK] Dependencies installed

rem ----- Migrate + seed -----
echo.
echo [..] Running database migrate + DEMO seed...
call pnpm db:setup
if errorlevel 1 (
  echo [ERROR] pnpm db:setup failed.
  echo         If the database was half-initialized, try:
  echo           docker compose down -v
  echo           then re-run setup-and-run.bat
  set "ERR=1"
  goto :fail
)
echo [OK] Database migrated and DEMO corpus seeded

rem ----- Open browser + start app -----
echo.
echo ============================================================
echo   Setup complete. Starting the app...
echo   URL: %APP_URL%
echo   Stop the server with Ctrl+C in this window.
echo ============================================================
echo.

start "" "%APP_URL%"
call pnpm dev
set "ERR=%ERRORLEVEL%"
goto :end

:fail
echo.
echo ============================================================
echo   Setup failed. See messages above.
echo ============================================================
echo.

:end
if not "%ERR%"=="0" (
  echo.
  pause
  exit /b %ERR%
)
endlocal
exit /b 0
