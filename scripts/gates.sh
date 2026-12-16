#!/usr/bin/env bash
# Gates: lint + typecheck + testes, dentro de container, contra um Postgres próprio (projeto catraca-gates).
# Sai com o código do container de testes.
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE=(docker compose -p "${CATRACA_PROJECT:-catraca}-gates" -f docker-compose.test.yml)

cleanup() { "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true; }
trap cleanup EXIT

status=0
"${COMPOSE[@]}" up --build --attach test --abort-on-container-exit --exit-code-from test || status=$?

if [ "$status" -eq 0 ]; then
  echo "gates: OK"
else
  echo "gates: FALHOU (exit $status)" >&2
fi
exit "$status"
