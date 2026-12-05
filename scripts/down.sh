#!/usr/bin/env bash
# Para e remove os containers e a rede da subida. O volume do banco é mantido.
set -euo pipefail
cd "$(dirname "$0")/.."

docker compose down --remove-orphans
