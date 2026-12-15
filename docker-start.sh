#!/bin/sh
set -eu

echo "=========================================="
echo "Starting Scripts Manager"
echo "=========================================="

echo "Applying Prisma database migrations..."
npx --no-install prisma migrate deploy

echo "Starting Next.js server..."
exec node server.js
