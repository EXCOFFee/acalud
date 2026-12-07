#!/usr/bin/env bash
# Levanta una base PostgreSQL DESCARTABLE en Docker para las pruebas E2E (Playwright), aplica las
# migraciones, deja el rol `acalud_app` (permisos mínimos, igual que en producción) y siembra datos.
# Nunca toca producción: usa el puerto 54329 de esta máquina. Requiere Docker.
set -euo pipefail

NOMBRE=acalud-e2e-pg
PUERTO=54329
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"

docker rm -f "$NOMBRE" >/dev/null 2>&1 || true
docker run -d --name "$NOMBRE" -e POSTGRES_PASSWORD=e2e -e POSTGRES_DB=acalud -p "$PUERTO:5432" postgres:16-alpine >/dev/null

echo "Esperando a PostgreSQL…"
for _ in $(seq 1 60); do
  if docker exec "$NOMBRE" pg_isready -U postgres -d acalud >/dev/null 2>&1; then break; fi
  sleep 1
done
sleep 2

# Migraciones como dueño (postgres), igual que en el deploy.
DIRECT_URL="postgresql://postgres:e2e@localhost:$PUERTO/acalud" node "$RAIZ/apps/api/scripts/migrate.mjs"
docker exec "$NOMBRE" psql -U postgres -d acalud -v ON_ERROR_STOP=1 -q -c "ALTER ROLE acalud_app LOGIN PASSWORD 'e2e'"
docker exec -i "$NOMBRE" psql -U postgres -d acalud -v ON_ERROR_STOP=1 -q < "$RAIZ/infra/scripts/e2e-seed.sql"
echo "Base E2E lista en postgresql://acalud_app:e2e@localhost:$PUERTO/acalud"
