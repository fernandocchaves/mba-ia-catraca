#!/usr/bin/env bash
# Sobe Postgres + app (migrações e seed rodam no boot do app) e espera o healthcheck.
set -euo pipefail
cd "$(dirname "$0")/.."

docker compose up -d --build --wait

port="${WEB_PORT:-3000}"
cat <<MSG

Catraca no ar: http://localhost:${port}
  Organizador A : org.a@catraca.dev / catraca123
  Organizador B : org.b@catraca.dev / catraca123
  Participante  : participante@catraca.dev / catraca123
  API parceiros : X-Api-Key: ${PARTNER_API_KEY:-catraca-partner-dev-key}
Derrubar: ./scripts/down.sh
MSG
