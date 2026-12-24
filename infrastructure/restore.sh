#!/usr/bin/env bash
# Opens a backup into a NEW database, next to the live one, and checks it. It never writes to the live one.
#   ./restore.sh backups/kiosk-20261222T000000Z.archive.gz.gpg            practise: checks it, then removes the copy
#   ./restore.sh backups/kiosk-....gpg --keep                             keeps it, to switch the API over to it
set -euo pipefail
cd "$(dirname "$0")"
file=${1:?Say which backup}
[ -f "$file" ] || { echo "No such file: $file" >&2; exit 1; }
copy="kiosk_restore_$(date -u +%Y%m%d%H%M%S)"

set -a; . ./backup.env; set +a
# The API's own user may be one that can't change history (npm run db:role). Backups and restores need more.
as=()
if [ -n "${MONGODB_ADMIN_URI:-}" ]; then
  # Handed over by name only, so the password never shows in the list of processes.
  export MONGODB_URI="$MONGODB_ADMIN_URI"
  as=(-e MONGODB_URI)
fi

gpg --batch --quiet --no-symkey-cache --decrypt --pinentry-mode loopback --passphrase-fd 3 "$file" 3<<<"$BACKUP_PASSPHRASE" |
  docker compose --env-file deploy.env run --rm -T "${as[@]}" -e COPY="$copy" tools '
  set -euo pipefail
  live=$(printf %s "$MONGODB_URI" | sed -E "s#^[^/]+//[^/]+/([^?]*).*#\1#")
  # The server without a database name, so the copy is the only place written to.
  server=$(printf %s "$MONGODB_URI" | sed -E "s#^([^/]+//[^/]+/)[^?]*#\1#")
  mongorestore --quiet --uri "$server" --archive --gzip --stopOnError \
    --nsInclude "$live.*" --nsFrom "$live.*" --nsTo "$COPY.*"
  mongosh --quiet "$server" --eval "
    const copy = db.getSiblingDB(\"$COPY\");
    const names = copy.getCollectionNames().sort();
    if (!names.includes(\"adminusers\") && !names.includes(\"adminUsers\")) { print(\"No staff in this backup\"); quit(1); }
    for (const n of names) print(n.padEnd(24), copy[n].countDocuments());
  "
'
admin=${MONGODB_URI:-}
export MONGODB_URI="$(printf %s "${MONGODB_URI:-$(sed -n 's/^MONGODB_URI=//p' api.env)}" | sed -E "s#^([^/]+//[^/]+/)[^?]*#\1$copy#")"
echo "Checking the ledger against every order, payment and payout…"
ok=0
docker compose --env-file deploy.env run --rm -T -e MONGODB_URI api node dist/reconcile.js --days 3650 || ok=1

if [ "${2:-}" = --keep ]; then
  echo "Kept as $copy. To use it: stop the API, change the database name in api.env to $copy, start it again,"
  echo "If the API has a user of its own, give it a role for that name first: npm run db:role -- $copy"
  echo "Then compare Safaricom's statement with it BEFORE approving any payout."
else
  export MONGODB_URI="$admin"
  docker compose --env-file deploy.env run --rm -T "${as[@]}" -e COPY="$copy" tools '
    server=$(printf %s "$MONGODB_URI" | sed -E "s#^([^/]+//[^/]+/)[^?]*#\1#")
    mongosh --quiet "$server" --eval "db.getSiblingDB(\"$COPY\").dropDatabase()" >/dev/null'
  echo "The practice copy has been removed."
fi
exit $ok
