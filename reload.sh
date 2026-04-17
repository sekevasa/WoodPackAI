#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# reload.sh — Reload WoodPack AI docker services after code changes
#
# Usage:
#   ./reload.sh            # restart backend + frontend (default)
#   ./reload.sh backend    # restart backend only
#   ./reload.sh frontend   # restart frontend only
#   ./reload.sh all        # rebuild images + restart everything (use after
#                          # requirements.txt or package.json changes)
# ─────────────────────────────────────────────────────────────────────────────

set -e
cd "$(dirname "$0")"

TARGET="${1:-default}"

echo ""
echo "🪵  WoodPack AI — Docker Reload"
echo "────────────────────────────────"

case "$TARGET" in

  backend)
    echo "↻  Restarting backend..."
    docker compose restart backend
    echo "✓  Backend restarted."
    echo ""
    echo "   Logs (Ctrl+C to stop):"
    docker compose logs -f --tail=30 backend
    ;;

  frontend)
    echo "↻  Restarting frontend..."
    docker compose restart frontend
    echo "✓  Frontend restarted."
    echo ""
    echo "   Logs (Ctrl+C to stop):"
    docker compose logs -f --tail=30 frontend
    ;;

  all)
    echo "⚙  Rebuilding images and restarting all services..."
    echo "   (Use this after changes to requirements.txt or package.json)"
    docker compose down --remove-orphans
    docker compose build --no-cache backend frontend
    docker compose up -d
    echo ""
    echo "✓  All services rebuilt and started."
    echo ""
    echo "   Logs (Ctrl+C to stop):"
    docker compose logs -f --tail=50 backend frontend
    ;;

  default)
    echo "↻  Restarting backend + frontend..."
    docker compose restart backend frontend
    echo "✓  Done."
    echo ""
    echo "   Services:"
    docker compose ps backend frontend
    echo ""
    echo "   Logs (Ctrl+C to stop):"
    docker compose logs -f --tail=30 backend frontend
    ;;

  *)
    echo "Unknown target: $TARGET"
    echo "Usage: ./reload.sh [backend|frontend|all]"
    exit 1
    ;;

esac
