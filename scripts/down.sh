#!/usr/bin/env bash
# Derruba tudo que o up.sh subiu. O volume do banco (catraca-db) é mantido.
set -euo pipefail
cd "$(dirname "$0")/.."

docker compose down --remove-orphans
