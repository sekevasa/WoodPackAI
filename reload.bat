@echo off
REM ─────────────────────────────────────────────────────────────────────────
REM reload.bat — Reload WoodPack AI docker services after code changes
REM
REM Usage:
REM   reload.bat              restart backend + frontend (default)
REM   reload.bat backend      restart backend only
REM   reload.bat frontend     restart frontend only
REM   reload.bat all          rebuild images + restart everything
REM                           (use after requirements.txt or package.json changes)
REM ─────────────────────────────────────────────────────────────────────────

cd /d "%~dp0"

echo.
echo WoodPack AI -- Docker Reload
echo --------------------------------

SET TARGET=%1
IF "%TARGET%"=="" SET TARGET=default

IF "%TARGET%"=="backend" GOTO BACKEND
IF "%TARGET%"=="frontend" GOTO FRONTEND
IF "%TARGET%"=="all" GOTO ALL
IF "%TARGET%"=="default" GOTO DEFAULT

echo Unknown target: %TARGET%
echo Usage: reload.bat [backend^|frontend^|all]
EXIT /B 1

:BACKEND
echo Restarting backend...
docker compose restart backend
echo Done. Showing logs (Ctrl+C to stop):
docker compose logs -f --tail=30 backend
GOTO END

:FRONTEND
echo Restarting frontend...
docker compose restart frontend
echo Done. Showing logs (Ctrl+C to stop):
docker compose logs -f --tail=30 frontend
GOTO END

:ALL
echo Rebuilding images and restarting all services...
echo (Use this after changes to requirements.txt or package.json)
docker compose down --remove-orphans
docker compose build --no-cache backend frontend
docker compose up -d
echo.
echo All services rebuilt and started.
docker compose ps
echo.
echo Logs (Ctrl+C to stop):
docker compose logs -f --tail=50 backend frontend
GOTO END

:DEFAULT
echo Restarting backend + frontend...
docker compose restart backend frontend
echo Done.
echo.
docker compose ps backend frontend
echo.
echo Logs (Ctrl+C to stop):
docker compose logs -f --tail=30 backend frontend

:END
