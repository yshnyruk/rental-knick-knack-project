#!/bin/sh
# Apply pending migrations before the API starts. Safe to repeat: migrate deploy only applies new ones.
# There is a single API instance (in-process scheduler), so no migration lock race.
set -e
npx prisma migrate deploy --schema prisma/schema.prisma
exec "$@"
