#!/usr/bin/env bash
# Makes one encrypted backup and copies it off this server. From cron, every 6 hours:
#   0 */6 * * * /srv/kiosk/backup.sh >> /var/log/kiosk-backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups && chmod 700 backups
name="kiosk-$(date -u +%Y%m%dT%H%M%SZ).dump.gpg"

# pg_dump sees the database as it was at one moment, so a backup never holds half a change.
set -a; . ./backup.env; set +a
# The API's own user may be one that can't change history (npm run db:role). Backups and restores need more.
as=()
if [ -n "${DATABASE_ADMIN_URL:-}" ]; then
  # Handed over by name only, so the password never shows in the list of processes.
  export DATABASE_URL="$DATABASE_ADMIN_URL"
  as=(-e DATABASE_URL)
fi
[ "${#BACKUP_PASSPHRASE}" -ge 32 ] || { echo 'Set BACKUP_PASSPHRASE in backup.env' >&2; exit 1; }
part="backups/.$name.part"
trap 'rm -f "$part"' EXIT
# Encrypted on its way to the disk: the plain copy never touches it.
docker compose --env-file deploy.env run --rm -T "${as[@]}" tools \
  'pg_dump --format=custom --no-owner --no-privileges "$DATABASE_URL"' |
  gpg --batch --yes --quiet --no-symkey-cache --symmetric --cipher-algo AES256 \
    --pinentry-mode loopback --passphrase-fd 3 -o "$part" 3<<<"$BACKUP_PASSPHRASE"
chmod 600 "$part" && mv "$part" "backups/$name"
size=$(stat -c %s "backups/$name")
[ "$size" -gt 1000 ] || { echo "The backup is only $size bytes" >&2; exit 1; }

if [ -n "${BACKUP_S3_URL:-}" ]; then
  # The key goes in through a file handle, so it never shows in the list of processes.
  curl --fail --silent --show-error --retry 5 --aws-sigv4 "aws:amz:${BACKUP_S3_REGION:-auto}:s3" \
    --config <(printf 'user = "%s:%s"\n' "$BACKUP_S3_ACCESS_KEY" "$BACKUP_S3_SECRET_KEY") \
    --upload-file "backups/$name" "${BACKUP_S3_URL%/}/$name"
else
  echo "WARNING: BACKUP_S3_URL is not set, so this backup is only on this server" >&2
fi
# Keep the last 12 here. The bucket's own rule decides how long the others stay.
ls -1t backups/kiosk-*.gpg | tail -n +13 | xargs -r rm --
[ -z "${BACKUP_HEARTBEAT_URL:-}" ] || curl -fsS --retry 3 -o /dev/null "$BACKUP_HEARTBEAT_URL"
echo "$(date -u +%FT%TZ) backup $name, $size bytes"
# So the console can show when the last one was, and raise an alarm when they stop.
docker compose --env-file deploy.env run --rm -T "${as[@]}" tools \
  'psql -qX "$DATABASE_URL" -c "insert into counters (id, value) values (\$\$mark:backup\$\$, (extract(epoch from now()) * 1000)::bigint) on conflict (id) do update set value = excluded.value"' ||
  echo 'WARNING: could not note the time of this backup' >&2
