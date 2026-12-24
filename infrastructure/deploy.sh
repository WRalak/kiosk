#!/usr/bin/env bash
# Puts a version live:   ./deploy.sh <api image> <console image>
# Goes back one:         ./deploy.sh --back
# Backs up, brings the database up to date, starts the new version, and goes back by itself if it isn't healthy.
set -euo pipefail
cd "$(dirname "$0")"
get() { sed -n "s/^$1=//p" deploy.env; }
put() { grep -q "^$1=" deploy.env && sed -i "s|^$1=.*|$1=$2|" deploy.env || echo "$1=$2" >> deploy.env; }
dc() { docker compose --env-file deploy.env "$@"; }

old_api=$(get API_IMAGE); old_console=$(get CONSOLE_IMAGE)
if [ "${1:-}" = --back ]; then
  api=$(get LAST_API_IMAGE); console=$(get LAST_CONSOLE_IMAGE)
  [ -n "$api" ] && [ -n "$console" ] || { echo 'There is no earlier version to go back to' >&2; exit 1; }
else
  api=${1:?Say which API image}; console=${2:?Say which console image}
fi
use() { put API_IMAGE "$1"; put CONSOLE_IMAGE "$2"; }

use "$api" "$console"
if [ "${SKIP_PULL:-}" != 1 ] && ! dc pull api console; then use "$old_api" "$old_console"; exit 1; fi
if [ -n "$old_api" ] && [ "${1:-}" != --back ]; then
  ./backup.sh || { use "$old_api" "$old_console"; echo 'No backup, so nothing was changed' >&2; exit 1; }
fi
# Migrations only add, so the version still running keeps working while they run.
# The API's own user may be one that can't change tables (npm run db:role). Handed over by name, so it never shows.
export DATABASE_ADMIN_URL="$([ ! -f backup.env ] || (. ./backup.env; printf %s "${DATABASE_ADMIN_URL:-}"))"
if [ "${1:-}" != --back ]; then
  if ! { dc run --rm -T -e DATABASE_ADMIN_URL api node dist/migrate.js && dc run --rm -T api node dist/setup.js; }; then
    use "$old_api" "$old_console"; echo 'The database step failed. The old version is still running' >&2; exit 1
  fi
fi
if ! dc up -d --wait --wait-timeout 120; then
  dc logs --tail 40 api console >&2 || true
  if [ -n "$old_api" ]; then
    echo 'The new version isn’t healthy. Going back' >&2
    use "$old_api" "$old_console"; dc up -d --wait --wait-timeout 120
  fi
  exit 1
fi
if [ -n "$old_api" ] && [ "$old_api" != "$api" ]; then put LAST_API_IMAGE "$old_api"; put LAST_CONSOLE_IMAGE "$old_console"; fi
echo "Live: $api"
dc exec -T api node -e "fetch('http://127.0.0.1:8787/health/ready').then(async r=>console.log(await r.text()))"
