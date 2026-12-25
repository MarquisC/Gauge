#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if command -v npm >/dev/null && npm --version >/dev/null 2>&1; then
  npm run desktop:uninstall -- "$@"
elif command -v mise >/dev/null; then
  mise exec node@24.24.0 -- npm run desktop:uninstall -- "$@"
else
  echo 'Install Node.js or remove Gauge Desktop.app from your Applications folder.' >&2
  exit 1
fi
