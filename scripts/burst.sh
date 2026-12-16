#!/usr/bin/env bash
# Rajada de concorrência do passo 15 do fluxo do avaliador (docs/BRIEF.md):
# N compras simultâneas pela API de parceiros num evento; imprime a contagem de status HTTP.
# Uso: ./scripts/burst.sh <eventId> [n=30]
# Esperado (evento novo com lotação 5, n=30): "5 202" e "25 409".
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "uso: $0 <eventId> [n=30]" >&2
  exit 2
fi

E4="$1"
N="${2:-30}"
API="${API:-http://localhost:${CATRACA_PORT:-3000}}"
KEY="${KEY:-catraca-partner-key}"

seq "$N" | xargs -P "$N" -I{} curl -s -o /dev/null -w "%{http_code}\n" \
  -X POST "$API/api/partner/events/$E4/purchases" \
  -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"buyerEmail":"carga{}@example.com","cardNumber":"4000000000000001"}' | sort | uniq -c
