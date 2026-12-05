#!/bin/sh
# Applies pending chat-database migrations, then starts the service.
# Migrations only ever touch the CHAT database (prisma/chat.prisma uses CHAT_DATABASE_URL);
# the ERP database is never migrated from here.
set -e

cd /app
if [ "${SKIP_MIGRATIONS:-0}" != "1" ]; then
  echo "Applying chat database migrations..."
  CHAT_DATABASE_URL="$CHAT_DATABASE_URL" node_modules/.bin/prisma migrate deploy --schema prisma/chat.prisma
fi

cd /app/packages/service
exec "$@"
