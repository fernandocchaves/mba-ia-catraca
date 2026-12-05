#!/usr/bin/env bash
# Gates: tsc + vitest (npm run check) num container, contra um Postgres descartável.
# Usa um projeto Compose próprio (não interfere no produto no ar), não abre porta no host
# e remove tudo (containers, rede, volumes) ao final, mesmo em falha ou Ctrl-C.
set -euo pipefail
cd "$(dirname "$0")/.."

hash="$(printf '%s' "$PWD" | cksum | cut -d' ' -f1)"
export COMPOSE_PROJECT_NAME="catraca-gates-${hash}"
compose=(docker compose -f compose.yaml -f compose.gates.yaml)

cleanup() {
  "${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM

set +e
"${compose[@]}" run --rm --build gates
status=$?
set -e

if [ "$status" -eq 0 ]; then
  echo "gates: OK"
else
  echo "gates: FALHOU (código $status)"
fi
exit "$status"
