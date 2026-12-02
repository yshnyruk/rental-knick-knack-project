#!/usr/bin/env bash
# Nightly backup: Postgres dump + uploaded photos. Run from cron on the VPS:
#   15 3 * * * /opt/nazva/backup.sh >> /opt/nazva/backups/backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")"
set -a; . ./.env; set +a

BACKUP_DIR="${BACKUP_DIR:-/opt/nazva/backups}"
KEEP="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"

echo "[$STAMP] dumping database"
docker compose exec -T db pg_dump -U "${POSTGRES_USER:-nazva}" -d "${POSTGRES_DB:-nazva}" -Fc --no-owner \
  > "$BACKUP_DIR/db-$STAMP.dump"

echo "[$STAMP] archiving uploads"
docker compose run --rm --no-deps -T --user 0 -v "$BACKUP_DIR:/backup" --entrypoint tar api \
  -czf "/backup/uploads-$STAMP.tar.gz" -C /data uploads

# Sanity check: an empty dump means something went wrong.
[ -s "$BACKUP_DIR/db-$STAMP.dump" ] || { echo "empty dump"; exit 1; }

if [ -n "${BACKUP_RCLONE_REMOTE:-}" ]; then
  echo "[$STAMP] copying off-site to $BACKUP_RCLONE_REMOTE"
  rclone copy "$BACKUP_DIR" "$BACKUP_RCLONE_REMOTE" --include "*-$STAMP.*"
fi

find "$BACKUP_DIR" -name 'db-*.dump' -mtime +"$KEEP" -delete
find "$BACKUP_DIR" -name 'uploads-*.tar.gz' -mtime +"$KEEP" -delete
echo "[$STAMP] done"
