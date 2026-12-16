#!/usr/bin/env bash
# Sobe app + Postgres (build, migrations e seed rodam no boot da app) e espera ficarem saudáveis.
set -euo pipefail
cd "$(dirname "$0")/.."

docker compose up -d --build --wait
echo
port="${CATRACA_PORT:-3000}"
echo "Catraca no ar: http://localhost:${port}  (health: http://localhost:${port}/health)"
