#!/usr/bin/env bash
# Sobe app + Postgres (build, migrations e seed rodam no boot da app) e espera ficarem saudáveis.
set -euo pipefail
cd "$(dirname "$0")/.."

docker compose up -d --build --wait
echo
echo "Catraca no ar: http://localhost:3000  (health: http://localhost:3000/health)"
