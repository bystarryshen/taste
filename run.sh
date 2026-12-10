#!/usr/bin/env bash
# Taste: run the website and the app on this Mac.
#   ./run.sh         build everything and serve it at http://localhost:8787/
#   ./run.sh dev     hot-reload mode for working on the app (http://localhost:5173/app/)
# Nothing is published. Without Pinterest keys in app/.env the app runs in demo mode.
set -euo pipefail
cd "$(dirname "$0")/app"

if ! command -v node >/dev/null 2>&1; then echo "Taste needs Node.js 20 or newer: https://nodejs.org" >&2; exit 1; fi
if ! command -v pnpm >/dev/null 2>&1; then echo "Taste needs pnpm. Install it with: npm install -g pnpm" >&2; exit 1; fi

if [ ! -d node_modules ]; then
  echo "Installing dependencies (first run only)…"
  pnpm install --frozen-lockfile
fi

if [ "${1:-}" = "dev" ]; then
  exec pnpm dev
else
  exec pnpm start
fi
