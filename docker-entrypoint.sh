#!/bin/sh
set -e

cd /app

# Apply database migrations before the API starts.
npx prisma migrate deploy --schema apps/api/prisma/schema.prisma

# Optional: create the demo data (users alice/bob/carol, password123) on first boot.
if [ "$SEED_DATABASE" = "true" ]; then
  npm run db:seed
fi

exec node apps/api/dist/index.js
