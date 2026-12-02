#!/usr/bin/env bash
# Restore a backup made by backup.sh. Stops the API while restoring.
#   ./restore.sh backups/db-20261202T031500Z.dump [backups/uploads-20261202T031500Z.tar.gz]
set -euo pipefail
cd "$(dirname "$0")"
set -a; . ./.env; set +a

DUMP="${1:?usage: restore.sh <db.dump> [uploads.tar.gz]}"
UPLOADS="${2:-}"

read -r -p "This REPLACES the live database${UPLOADS:+ and photos}. Type 'restore' to continue: " ok
[ "$ok" = "restore" ] || exit 1

docker compose stop api web
docker compose exec -T db pg_restore -U "${POSTGRES_USER:-nazva}" -d "${POSTGRES_DB:-nazva}" \
  --clean --if-exists --no-owner < "$DUMP"

if [ -n "$UPLOADS" ]; then
  docker compose run --rm --no-deps -T --user 0 -v "$(realpath "$(dirname "$UPLOADS")"):/backup" --entrypoint sh api \
    -c "rm -rf /data/uploads/* && tar -xzf /backup/$(basename "$UPLOADS") -C /data && chown -R node:node /data/uploads"
fi

docker compose up -d
echo "Restored. Check: curl -fsS https://$DOMAIN/api/health"
