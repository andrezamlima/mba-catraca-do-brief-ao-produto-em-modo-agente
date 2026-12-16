#!/usr/bin/env bash
# Roda só alguns testes no mesmo ambiente do gates (container + Postgres próprio).
# Uso: ./scripts/test.sh tests/auth.test.ts [outros arquivos ou filtros do vitest]
# Sem argumentos, roda a suíte inteira (sem lint/typecheck).
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE=(docker compose -p "${CATRACA_PROJECT:-catraca}-gates" -f docker-compose.test.yml)

cleanup() { "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true; }
trap cleanup EXIT

"${COMPOSE[@]}" build test
"${COMPOSE[@]}" run --rm test npx vitest run "$@"
