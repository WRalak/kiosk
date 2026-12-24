#!/usr/bin/env bash
# Opens a backup into a NEW database, next to the live one, and checks it. It never writes to the live one.
#   ./restore.sh backups/kiosk-20261222T000000Z.dump.gpg            practise: checks it, then removes the copy
#   ./restore.sh backups/kiosk-....gpg --keep                             keeps it, to switch the API over to it
set -euo pipefail
cd "$(dirname "$0")"
file=${1:?Say which backup}
[ -f "$file" ] || { echo "No such file: $file" >&2; exit 1; }
copy="kiosk_restore_$(date -u +%Y%m%d%H%M%S)"

set -a; . ./backup.env; set +a
# The API's own user may be one that can't change history (npm run db:role). Backups and restores need more.
as=()
if [ -n "${DATABASE_ADMIN_URL:-}" ]; then
  # Handed over by name only, so the password never shows in the list of processes.
  export DATABASE_URL="$DATABASE_ADMIN_URL"
  as=(-e DATABASE_URL)
fi

gpg --batch --quiet --no-symkey-cache --decrypt --pinentry-mode loopback --passphrase-fd 3 "$file" 3<<<"$BACKUP_PASSPHRASE" |
  docker compose --env-file deploy.env run --rm -T "${as[@]}" -e COPY="$copy" tools '
  set -euo pipefail
  # A database of its own is the only place written to.
  psql -qX "$DATABASE_URL" -c "create database $COPY"
  copy=$(printf %s "$DATABASE_URL" | sed -E "s#^([^/]+//[^/]+/)[^?]*#\1$COPY#")
  pg_restore --no-owner --no-privileges --exit-on-error --dbname "$copy" ||
    { psql -qX "$DATABASE_URL" -c "drop database $COPY with (force)"; exit 1; }
  psql -qXAt "$copy" -v ON_ERROR_STOP=1 <<"SQL"
    do $$ begin
      if not exists (select from admin_users) then raise exception $m$No staff in this backup$m$; end if;
    end $$;
    select format($m$select rpad(%L, 24) || count(*) from public.%I$m$, tablename, tablename)
      from pg_tables where schemaname = $m$public$m$ order by tablename \gexec
SQL
'
admin=${DATABASE_URL:-}
export DATABASE_URL="$(printf %s "${DATABASE_URL:-$(sed -n 's/^DATABASE_URL=//p' api.env)}" | sed -E "s#^([^/]+//[^/]+/)[^?]*#\1$copy#")"
echo "Checking the ledger against every order, payment and payout…"
ok=0
docker compose --env-file deploy.env run --rm -T -e DATABASE_URL api node dist/reconcile.js --days 3650 || ok=1

if [ "${2:-}" = --keep ]; then
  echo "Kept as $copy. To use it: stop the API, change the database name in api.env to $copy, start it again."
  echo "If the API has a user of its own, let it in first: npm run db:role -- $copy"
  echo "Then compare Safaricom's statement with it BEFORE approving any payout."
else
  export DATABASE_URL="$admin"
  docker compose --env-file deploy.env run --rm -T "${as[@]}" -e COPY="$copy" tools '
    psql -qX "$DATABASE_URL" -c "drop database $COPY with (force)"'
  echo "The practice copy has been removed."
fi
if [ $ok = 0 ]; then
  # The admin console shows when a restore last worked. Not being able to note it doesn't undo the restore.
  export DATABASE_URL="$admin"
  docker compose --env-file deploy.env run --rm -T "${as[@]}" tools \
    'psql -qX "$DATABASE_URL" -c "insert into counters (id, value) values (\$\$mark:restore\$\$, (extract(epoch from now()) * 1000)::bigint) on conflict (id) do update set value = excluded.value"' ||
    echo "The restore worked, but it couldn't be noted for the admin console."
fi
exit $ok
