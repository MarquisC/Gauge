#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if command -v npm >/dev/null && npm --version >/dev/null 2>&1; then
  npm ci
  npm run desktop:install -- "$@"
elif command -v mise >/dev/null; then
  mise exec node@24.24.0 -- npm ci
  mise exec node@24.24.0 -- npm run desktop:install -- "$@"
else
  echo 'Install Node.js 22.12 or later, then run this script again.' >&2
  exit 1
fi
