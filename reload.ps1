# ─────────────────────────────────────────────────────────────────────────────
# reload.ps1 — Reload WoodPack AI docker services after code changes
#
# Usage:
#   .\reload.ps1            # restart backend + frontend (default)
#   .\reload.ps1 backend    # restart backend only
#   .\reload.ps1 frontend   # restart frontend only
#   .\reload.ps1 all        # rebuild images + restart everything (use after
#                           # requirements.txt or package.json changes)
# ─────────────────────────────────────────────────────────────────────────────

param(
    [string]$Target = "default"
)

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "WoodPack AI - Docker Reload" -ForegroundColor Cyan
Write-Host "----------------------------"

switch ($Target) {
    "backend" {
        Write-Host "Restarting backend..."
        docker compose restart backend
        Write-Host "Backend restarted." -ForegroundColor Green
        Write-Host ""
        Write-Host "Logs (Ctrl+C to stop):"
        docker compose logs -f --tail=30 backend
    }
    "frontend" {
        Write-Host "Restarting frontend..."
        docker compose restart frontend
        Write-Host "Frontend restarted." -ForegroundColor Green
        Write-Host ""
        Write-Host "Logs (Ctrl+C to stop):"
        docker compose logs -f --tail=30 frontend
    }
    "all" {
        Write-Host "Rebuilding images and restarting all services..."
        Write-Host "(Use this after changes to requirements.txt or package.json)"
        docker compose down --remove-orphans
        docker compose build --no-cache backend frontend
        docker compose up -d
        Write-Host ""
        Write-Host "All services rebuilt and started." -ForegroundColor Green
        Write-Host ""
        Write-Host "Logs (Ctrl+C to stop):"
        docker compose logs -f --tail=50 backend frontend
    }
    "default" {
        Write-Host "Restarting backend + frontend..."
        docker compose restart backend frontend
        Write-Host "Done." -ForegroundColor Green
        Write-Host ""
        Write-Host "Services:"
        docker compose ps backend frontend
        Write-Host ""
        Write-Host "Logs (Ctrl+C to stop):"
        docker compose logs -f --tail=30 backend frontend
    }
    default {
        Write-Host "Unknown target: $Target" -ForegroundColor Red
        Write-Host "Usage: .\reload.ps1 [backend|frontend|all]"
        exit 1
    }
}
