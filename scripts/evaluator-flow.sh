#!/usr/bin/env bash
# Fluxo do avaliador (docs/BRIEF.md, passos 2–16) automatizado por HTTP: API de parceiros por
# X-Api-Key e área /org, vitrine e "Meus ingressos" por cookies de login. Não substitui o fluxo
# manual da UI (passos 1, 17 e 18 e a verificação visual).
#
# Uso: ./scripts/evaluator-flow.sh       (contra um ambiente recém-subido com ./scripts/up.sh)
# Variáveis: API/WEB (padrão http://localhost:${CATRACA_PORT:-3000}), KEY (padrão catraca-partner-key).
# Respeita os tempos reais do gateway: leva ~2,5 min (passos 8 e 14 esperam 45 s).
# Imprime PASS/FAIL por verificação e um resumo; sai com 1 se algo falhar.
set -uo pipefail

API="${API:-http://localhost:${CATRACA_PORT:-3000}}"
WEB="${WEB:-$API}"
KEY="${KEY:-catraca-partner-key}"
PASSWORD="catraca123"
ORG_A="orga@catraca.dev"
ORG_B="orgb@catraca.dev"
PARTICIPANT="participante@catraca.dev"

command -v curl >/dev/null || { echo "curl é necessário" >&2; exit 2; }
command -v node >/dev/null || { echo "node é necessário (parse de JSON)" >&2; exit 2; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
RUN="$(date +%s)"

PASSES=0
FAILS=0
FAILED=()

# ---------- utilidades ----------

# Datas no formato de <input type="datetime-local">; GNU date com fallback para BSD (macOS).
next_month() { date -d "+1 month" +%Y-%m-%dT20:00 2>/dev/null || date -v+1m +%Y-%m-%dT20:00; }
yesterday() { date -d "yesterday" +%Y-%m-%dT20:00 2>/dev/null || date -v-1d +%Y-%m-%dT20:00; }
NEXT_MONTH="$(next_month)"
YESTERDAY="$(yesterday)"

step() { printf '\n== Passo %s\n' "$*"; }
pass() { PASSES=$((PASSES + 1)); printf '  PASS  %s\n' "$1"; }
fail() {
  FAILS=$((FAILS + 1))
  FAILED+=("$CURRENT_STEP: $1")
  printf '  FAIL  %s\n' "$1"
  [ -n "${2:-}" ] && printf '        %s\n' "$2"
  return 0
}
CURRENT_STEP=""
begin() { CURRENT_STEP="$1"; step "$1"; }

# check <descrição> <esperado> <obtido>
check() { if [ "$2" = "$3" ]; then pass "$1"; else fail "$1" "esperado: $2 | obtido: $3"; fi; }
# has <descrição> <texto> <agulha>   /  hasnt <descrição> <texto> <agulha>
has() { if printf '%s' "$2" | grep -qF -- "$3"; then pass "$1"; else fail "$1" "não encontrado: $3"; fi; }
hasnt() { if printf '%s' "$2" | grep -qF -- "$3"; then fail "$1" "encontrado: $3"; else pass "$1"; fi; }

# http <método> <url> [args do curl...] → STATUS, BODY, LOCATION
http() {
  local method="$1" url="$2"
  shift 2
  STATUS="$(curl -s -X "$method" -o "$TMP/body" -D "$TMP/headers" -w '%{http_code}' "$@" "$url")"
  BODY="$(cat "$TMP/body")"
  LOCATION="$(grep -i '^location:' "$TMP/headers" | tail -1 | sed 's/^[Ll]ocation: *//' | tr -d '\r')"
}

# Requisições de API de parceiros
api_get() { http GET "$API$1" -H "X-Api-Key: $KEY"; }
api_buy() {
  http POST "$API/api/partner/events/$1/purchases" -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
    -d "{\"buyerEmail\":\"$2\",\"cardNumber\":\"$3\"}"
}

# jget <json> <expressão JS sobre `o`>
jget() {
  node -e 'let o; try { o = JSON.parse(process.argv[1]); } catch { process.stdout.write("<json inválido>"); process.exit(0); }
    let v; try { v = new Function("o", "return (" + process.argv[2] + ")")(o); } catch { v = undefined; }
    process.stdout.write(v === undefined ? "<undefined>" : typeof v === "object" ? JSON.stringify(v) : String(v));' "$1" "$2"
}

ticket_status() { api_get "/api/partner/tickets/$1"; jget "$BODY" 'o.status'; }
listed_event() { api_get "/api/partner/events"; jget "$BODY" "o.find((e) => e.id === '$1') ?? null"; }
listed_seats() { api_get "/api/partner/events"; jget "$BODY" "(o.find((e) => e.id === '$1') ?? {}).availableSeats"; }

# wait_status <ticketId> <status> <timeout s> → ecoa o último status visto
wait_status() {
  local id="$1" want="$2" deadline=$(( $(date +%s) + $3 )) s=""
  while :; do
    s="$(ticket_status "$id")"
    [ "$s" = "$want" ] && break
    [ "$(date +%s)" -ge "$deadline" ] && break
    sleep 0.5
  done
  printf '%s' "$s"
}

# sleep_until <epoch>
sleep_until() { local now; now="$(date +%s)"; [ "$1" -gt "$now" ] && sleep $(( $1 - now )); return 0; }

# Área /org e vitrine (cookies)
login() { # <jar> <email>
  http POST "$WEB/login" -c "$1" -b "$1" --data-urlencode "email=$2" --data-urlencode "password=$PASSWORD"
  [ "$STATUS" = "302" ]
}
create_event() { # <jar> <nome> <data> <lotação> <preço> → STATUS; EVENT_ID se 302
  http POST "$WEB/org/events" -b "$1" -c "$1" --data-urlencode "name=$2" --data-urlencode "startsAt=$3" \
    --data-urlencode "venue=Bar do Teste" --data-urlencode "capacity=$4" --data-urlencode "price=$5"
  EVENT_ID="${LOCATION##*/org/events/}"
}
edit_event() { # <jar> <id> <nome> <data> <lotação> <preço>
  http POST "$WEB/org/events/$2" -b "$1" -c "$1" --data-urlencode "name=$3" --data-urlencode "startsAt=$4" \
    --data-urlencode "venue=Bar do Teste" --data-urlencode "capacity=$5" --data-urlencode "price=$6"
}
publish_event() { http POST "$WEB/org/events/$2/publish" -b "$1" -c "$1"; }
manage_page() { http GET "$WEB/org/events/$2" -b "$1" -c "$1"; }
checkin() { # <jar> <eventId> <código> → ecoa a mensagem de #checkin-result
  http POST "$WEB/org/events/$2/checkin" -b "$1" -c "$1" --data-urlencode "code=$3"
  printf '%s' "$BODY" | sed -n 's/.*id="checkin-result"[^>]*>\([^<]*\)<.*/\1/p' | head -1
}
dash() { printf '%s' "$1" | sed -n "s/.*id=\"dash-$2\">\([^<]*\)<.*/\1/p" | head -1; }
# check_dash <descrição> <html> confirmed pending checkins available revenue refunded
check_dash() {
  local got want
  got="$(dash "$2" confirmed)/$(dash "$2" pending)/$(dash "$2" checkins)/$(dash "$2" available)/$(dash "$2" revenue)/$(dash "$2" refunded)"
  want="$3/$4/$5/$6/$7/$8"
  check "$1 (Confirmados/Pendentes/Check-ins/Vagas/Receita/Estornados)" "$want" "$got"
}

A="$TMP/a.jar"
B="$TMP/b.jar"
P="$TMP/p.jar"
N="$TMP/new.jar"

echo "Fluxo do avaliador contra $API (WEB=$WEB) — execução $RUN"
http GET "$API/health"
if [ "$STATUS" != "200" ]; then
  echo "Produto não responde em $API/health (HTTP $STATUS). Suba com ./scripts/up.sh." >&2
  exit 2
fi

login "$A" "$ORG_A" || { echo "login de $ORG_A falhou (HTTP $STATUS)" >&2; exit 2; }
login "$B" "$ORG_B" || { echo "login de $ORG_B falhou (HTTP $STATUS)" >&2; exit 2; }
login "$P" "$PARTICIPANT" || { echo "login de $PARTICIPANT falhou (HTTP $STATUS)" >&2; exit 2; }

# ---------- 2 ----------
begin "2 — rascunho fora da vitrine e da API"
E1_NAME="E1 Fluxo $RUN"
create_event "$A" "$E1_NAME" "$NEXT_MONTH" 2 "100,00"
check "A cria E1 (lotação 2, R\$ 100,00) → 302" "302" "$STATUS"
E1="$EVENT_ID"
echo "  E1=$E1"
http GET "$WEB/"
hasnt "vitrine (deslogado) não mostra E1" "$BODY" "$E1"
check "API não lista E1 (rascunho)" "null" "$(listed_event "$E1")"

# ---------- 3 ----------
begin "3 — data de ontem é rejeitada"
create_event "$A" "Ontem $RUN" "$YESTERDAY" 2 "100,00"
check "criação com data de ontem → 422" "422" "$STATUS"

# ---------- 4 ----------
begin "4 — publicar E1"
publish_event "$A" "$E1"
check "publicar E1 → 302" "302" "$STATUS"
http GET "$WEB/"
has "vitrine mostra E1" "$BODY" "$E1"
check "API lista E1 com availableSeats 2 e priceCents 10000" '{"seats":2,"price":10000}' \
  "$(api_get /api/partner/events; jget "$BODY" "((e) => e && { seats: e.availableSeats, price: e.priceCents })(o.find((e) => e.id === '$E1'))")"

# ---------- 5 (por HTTP, para obter C1) ----------
begin "5 — participante novo compra E1 na vitrine (0001)"
NEW_EMAIL="participante-$RUN@example.com"
http POST "$WEB/signup" -c "$N" -b "$N" --data-urlencode "name=Pessoa Fluxo" --data-urlencode "email=$NEW_EMAIL" \
  --data-urlencode "password=$PASSWORD"
check "cadastro do participante → 302" "302" "$STATUS"
http POST "$WEB/events/$E1/purchase" -b "$N" -c "$N" --data-urlencode "cardNumber=4000000000000001"
check "compra na vitrine → 302 para Meus ingressos" "302" "$STATUS"
C1="${LOCATION##*nova=}"
echo "  C1=$C1"
http GET "$WEB/my-tickets" -b "$N"
has "Meus ingressos: C1 pendente, com evento" "$BODY" "data-ticket-code=\"$C1\" data-status=\"pending\""
has "Meus ingressos: nome do evento" "$BODY" "$E1_NAME"
deadline=$(( $(date +%s) + 5 ))
while :; do
  http GET "$WEB/my-tickets" -b "$N"
  printf '%s' "$BODY" | grep -qF "data-ticket-code=\"$C1\" data-status=\"confirmed\"" && break
  [ "$(date +%s)" -ge "$deadline" ] && break
  sleep 0.5
done
has "em até 5 s, C1 confirmado em Meus ingressos" "$BODY" "data-ticket-code=\"$C1\" data-status=\"confirmed\""

# ---------- 6 ----------
begin "6 — compra pela API com 0004 (recusa lenta)"
api_buy "$E1" "t2-$RUN@example.com" "4000000000000004"
T2_AT="$(date +%s)"
check "202" "202" "$STATUS"
check "status pending" "pending" "$(jget "$BODY" 'o.status')"
T2="$(jget "$BODY" 'o.ticketId')"
C2="$(jget "$BODY" 'o.code')"
echo "  T2=$T2 C2=$C2"
check "E1 com availableSeats 0" "0" "$(listed_seats "$E1")"

# ---------- 7 ----------
begin "7 — esgotado antes de 30 s"
api_buy "$E1" "t-$RUN@example.com" "4000000000000001"
check "compra pela API → 409" "409" "$STATUS"
check "corpo sold_out" '{"error":"sold_out"}' "$BODY"
http GET "$WEB/events/$E1" -b "$N"
has "vitrine exibe Ingressos esgotados ao participante do passo 5" "$BODY" "Ingressos esgotados"
check "ainda antes de 30 s do passo 6" "yes" "$([ $(( $(date +%s) - T2_AT )) -lt 30 ] && echo yes || echo no)"

# ---------- 8 ----------
begin "8 — 45 s depois do passo 6: T2 recusado, vaga liberada; T3 confirmado"
echo "  aguardando 45 s do passo 6..."
sleep_until $(( T2_AT + 45 ))
check "T2 declined" "declined" "$(ticket_status "$T2")"
check "E1 com availableSeats 1" "1" "$(listed_seats "$E1")"
api_buy "$E1" "t3-$RUN@example.com" "4000000000000001"
check "compra T3 → 202" "202" "$STATUS"
T3="$(jget "$BODY" 'o.ticketId')"
check "em até 5 s, T3 confirmed" "confirmed" "$(wait_status "$T3" confirmed 5)"

# ---------- 9 ----------
begin "9 — lotação/preço e painel"
edit_event "$A" "$E1" "$E1_NAME" "$NEXT_MONTH" 1 "100,00"
check "reduzir lotação para 1 → 422" "422" "$STATUS"
edit_event "$A" "$E1" "$E1_NAME" "$NEXT_MONTH" 3 "150,00"
check "preço R\$ 150,00 e lotação 3 → 302" "302" "$STATUS"
api_buy "$E1" "t4-$RUN@example.com" "4000000000000001"
check "compra T4 → 202" "202" "$STATUS"
T4="$(jget "$BODY" 'o.ticketId')"
check "T4 confirmed" "confirmed" "$(wait_status "$T4" confirmed 10)"
manage_page "$A" "$E1"
check_dash "painel de E1" "$BODY" 3 0 0 0 "R\$ 350,00" 0

# ---------- 10 ----------
begin "10 — check-in de E1"
check "C1 → Entrada liberada" "Entrada liberada" "$(checkin "$A" "$E1" "$C1")"
check "C1 de novo → Ingresso já utilizado" "Ingresso já utilizado" "$(checkin "$A" "$E1" "$C1")"
check "C2 → Ingresso não confirmado" "Ingresso não confirmado" "$(checkin "$A" "$E1" "$C2")"
check "ZZZZZZZZ → Ingresso inválido para este evento" "Ingresso inválido para este evento" "$(checkin "$A" "$E1" ZZZZZZZZ)"
manage_page "$A" "$E1"
check "painel de E1: Check-ins 1" "1" "$(dash "$BODY" checkins)"
E1_URL="$WEB/org/events/$E1"

# ---------- 11 ----------
begin "11 — isolamento (B, participante, visitante) e C3"
http GET "$WEB/org/events" -b "$B"
check "B: lista da área /org → 200" "200" "$STATUS"
hasnt "B: lista não mostra E1 (nome)" "$BODY" "$E1_NAME"
hasnt "B: lista não mostra E1 (id)" "$BODY" "$E1"
http GET "$E1_URL" -b "$B"
check "B: endereço de E1 → 404" "404" "$STATUS"
hasnt "B: sem o nome de E1" "$BODY" "$E1_NAME"
hasnt "B: sem números do painel" "$BODY" "dash-"
hasnt "B: sem códigos de ingresso" "$BODY" "$C1"
E2_NAME="E2 Fluxo B $RUN"
create_event "$B" "$E2_NAME" "$NEXT_MONTH" 1 "20,00"
check "B cria E2 → 302" "302" "$STATUS"
publish_event "$B" "$EVENT_ID"
check "B publica E2 → 302" "302" "$STATUS"
E2="$(api_get /api/partner/events; jget "$BODY" "(o.find((e) => e.name === '$E2_NAME') ?? {}).id")"
check "E2 na listagem da API" "$EVENT_ID" "$E2"
api_buy "$E2" "c3-$RUN@example.com" "4000000000000001"
check "compra de E2 → 202" "202" "$STATUS"
C3="$(jget "$BODY" 'o.code')"
http GET "$E1_URL" -b "$P"
hasnt "participante da seed: sem o nome de E1" "$BODY" "$E1_NAME"
hasnt "participante da seed: sem painel" "$BODY" "dash-"
check "participante da seed: sem acesso (302/403)" "yes" "$(case $STATUS in 302 | 401 | 403 | 404) echo yes ;; *) echo "no ($STATUS)" ;; esac)"
http GET "$E1_URL"
hasnt "visitante: sem o nome de E1" "$BODY" "$E1_NAME"
hasnt "visitante: sem painel" "$BODY" "dash-"
check "visitante: sem acesso (302/401)" "yes" "$(case $STATUS in 302 | 401 | 403 | 404) echo yes ;; *) echo "no ($STATUS)" ;; esac)"
check "A: C3 no check-in de E1 → Ingresso inválido para este evento" "Ingresso inválido para este evento" \
  "$(checkin "$A" "$E1" "$C3")"

# ---------- 12 ----------
begin "12 — E3: compra lenta (T5) e rápida (T6), cancelamento antes de 30 s"
E3_NAME="E3 Fluxo $RUN"
create_event "$A" "$E3_NAME" "$NEXT_MONTH" 5 "50,00"
check "A cria E3 → 302" "302" "$STATUS"
E3="$EVENT_ID"
publish_event "$A" "$E3"
check "A publica E3 → 302" "302" "$STATUS"
manage_page "$A" "$E3"
has "gestão de E3 tem o botão Cancelar evento" "$BODY" "action=\"/org/events/$E3/cancel\""
api_buy "$E3" "t5-$RUN@example.com" "4000000000000003"
T5_AT="$(date +%s)"
check "T5 (0003) → 202" "202" "$STATUS"
T5="$(jget "$BODY" 'o.ticketId')"
api_buy "$E3" "t6-$RUN@example.com" "4000000000000001"
check "T6 (0001) → 202" "202" "$STATUS"
T6="$(jget "$BODY" 'o.ticketId')"
C6="$(jget "$BODY" 'o.code')"
echo "  E3=$E3 T5=$T5 T6=$T6 C6=$C6"
check "T6 confirmed" "confirmed" "$(wait_status "$T6" confirmed 10)"
check "T5 ainda pending" "pending" "$(ticket_status "$T5")"
http POST "$WEB/org/events/$E3/cancel" -b "$A" -c "$A"
CANCEL_AT="$(date +%s)"
check "cancelar E3 → 302" "302" "$STATUS"
check "cancelado antes de 30 s da compra de T5" "yes" "$([ $((CANCEL_AT - T5_AT)) -lt 30 ] && echo yes || echo no)"

# ---------- 13 ----------
begin "13 — E3 fora de venda; T6 refunded e T5 cancelled em até 10 s; gestão sem edição"
http GET "$WEB/"
hasnt "vitrine não mostra E3" "$BODY" "$E3"
check "API não lista E3" "null" "$(listed_event "$E3")"
api_buy "$E3" "x-$RUN@example.com" "4000000000000001"
check "compra de E3 → 404" "404" "$STATUS"
check "corpo event_not_available" '{"error":"event_not_available"}' "$BODY"
check "T6 refunded (≤ 10 s)" "refunded" "$(wait_status "$T6" refunded $((CANCEL_AT + 10 - $(date +%s))))"
check "T5 cancelled (≤ 10 s)" "cancelled" "$(wait_status "$T5" cancelled $((CANCEL_AT + 10 - $(date +%s))))"
manage_page "$A" "$E3"
has "gestão de E3 mostra Evento cancelado" "$BODY" "Evento cancelado"
hasnt "gestão de E3 sem formulário de edição" "$BODY" "action=\"/org/events/$E3\""
hasnt "gestão de E3 sem formulário de publicar" "$BODY" "action=\"/org/events/$E3/publish\""
hasnt "gestão de E3 sem botão de cancelar" "$BODY" "action=\"/org/events/$E3/cancel\""
edit_event "$A" "$E3" "Editado $RUN" "$NEXT_MONTH" 10 "1,00"
check "POST de edição em E3 → 409" "409" "$STATUS"
publish_event "$A" "$E3"
check "POST de publicação em E3 → 409" "409" "$STATUS"
http POST "$WEB/org/events/$E3/cancel" -b "$A" -c "$A"
check "cancelar E3 de novo → 409" "409" "$STATUS"
manage_page "$A" "$E3"
has "E3 continua com o nome original" "$BODY" "<h1>$E3_NAME</h1>"

# ---------- 14 ----------
begin "14 — 45 s depois de T5: continua cancelled; check-in e painel de E3"
echo "  aguardando 45 s da compra de T5..."
sleep_until $((T5_AT + 45))
check "T5 continua cancelled" "cancelled" "$(ticket_status "$T5")"
check "T6 continua refunded" "refunded" "$(ticket_status "$T6")"
check "C6 no check-in de E3 → Evento cancelado" "Evento cancelado" "$(checkin "$A" "$E3" "$C6")"
manage_page "$A" "$E3"
check_dash "painel de E3" "$BODY" 0 0 0 0 "R\$ 0,00" 1

# ---------- 15 ----------
burst_round() { # <rótulo>
  local label="$1" id counts
  create_event "$A" "$label Fluxo $RUN" "$NEXT_MONTH" 5 "10,00"
  check "A cria $label → 302" "302" "$STATUS"
  id="$EVENT_ID"
  publish_event "$A" "$id"
  check "A publica $label → 302" "302" "$STATUS"
  counts="$(seq 30 | xargs -P 30 -I{} curl -s -o /dev/null -w "%{http_code}\n" \
    -X POST "$API/api/partner/events/$id/purchases" \
    -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
    -d "{\"buyerEmail\":\"carga{}-$RUN@example.com\",\"cardNumber\":\"4000000000000001\"}" | sort | uniq -c |
    awk '{printf "%s:%s ", $2, $1}')"
  check "$label: 30 compras simultâneas → 5×202 e 25×409" "202:5 409:25 " "$counts"
  local deadline=$(( $(date +%s) + 10 )) got=""
  while :; do
    manage_page "$A" "$id"
    got="$(dash "$BODY" confirmed)/$(dash "$BODY" available)"
    [ "$got" = "5/0" ] && break
    [ "$(date +%s)" -ge "$deadline" ] && break
    sleep 0.5
  done
  check "$label: em até 10 s, painel Confirmados 5 e Vagas 0" "5/0" "$got"
}
begin "15 — rajada de concorrência (E4 e E5)"
burst_round E4
burst_round E5

# ---------- 16 ----------
begin "16 — erros da API"
for route in "GET /api/partner/events" "POST /api/partner/events/$E1/purchases" "GET /api/partner/tickets/$T3"; do
  method="${route%% *}"
  path="${route#* }"
  body=()
  [ "$method" = POST ] && body=(-H "Content-Type: application/json" -d '{"buyerEmail":"a@example.com","cardNumber":"4000000000000001"}')
  http "$method" "$API$path" ${body[@]+"${body[@]}"}
  check "$method $path sem chave → 401 unauthorized" '401 {"error":"unauthorized"}' "$STATUS $BODY"
  http "$method" "$API$path" -H "X-Api-Key: chave-errada" ${body[@]+"${body[@]}"}
  check "$method $path com chave errada → 401 unauthorized" '401 {"error":"unauthorized"}' "$STATUS $BODY"
done
api_buy "$E1" "a-$RUN@example.com" "123"
check "cardNumber 123 → 422 invalid_request" '422 {"error":"invalid_request"}' "$STATUS $BODY"
api_get "/api/partner/tickets/tkt_naoexiste_$RUN"
check "ticketId inexistente → 404 ticket_not_found" '404 {"error":"ticket_not_found"}' "$STATUS $BODY"

# ---------- resumo ----------
printf '\n== Resumo: %d PASS, %d FAIL\n' "$PASSES" "$FAILS"
if [ "$FAILS" -gt 0 ]; then
  for f in "${FAILED[@]}"; do printf '  FAIL  %s\n' "$f"; done
  exit 1
fi
echo "Fluxo do avaliador (partes de API): tudo PASS"
