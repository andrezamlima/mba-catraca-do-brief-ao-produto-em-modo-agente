# F05 — API de parceiros · Spec

**Wave:** W3 (paralela com F04 e F06) · **Consome:** F01 (`config.PARTNER_API_KEY`), F02 (`listOnSaleEvents`, `formatStartsAtIso`), F03 (`purchaseTicket`, `seatStats`, `getTicket`)
**Critérios do PRD:** F05-AC01..AC06, X06, X07, X08

Contrato fixo do brief. Plugin Fastify encapsulado em `src/routes/partner.ts`, prefixo `/api/partner`.

## Autenticação
`onRequest` do plugin: `X-Api-Key` ausente ou diferente de `PARTNER_API_KEY` (comparação com `crypto.timingSafeEqual`) → `401 {"error":"unauthorized"}`. Roda antes de qualquer parsing ou validação, então vale para as três rotas e para qualquer corpo.

## Rotas
### `GET /api/partner/events` → 200
```json
[{ "id": "evt_...", "name": "...", "startsAt": "2026-12-05T21:00:00-03:00", "priceCents": 10000, "availableSeats": 2 }]
```
Somente `listOnSaleEvents()`; `availableSeats` vem de `seatStats(id).available`.

### `POST /api/partner/events/:eventId/purchases` → 202
Corpo `{ "buyerEmail", "cardNumber" }` → `202 {"ticketId","code","status":"pending"}`.
Erros na ordem do brief (a ordem é a mesma de `purchaseTicket`):
1. corpo inválido (JSON malformado, não objeto, campo faltando, e-mail mal formado, cartão sem 16 dígitos) → `422 {"error":"invalid_request"}`
2. evento inexistente, rascunho ou cancelado → `404 {"error":"event_not_available"}`
3. sem vaga → `409 {"error":"sold_out"}`

O plugin define um `setErrorHandler` próprio, para que erros de parsing do Fastify (JSON inválido, content-type errado, corpo vazio) virem `422 invalid_request` em vez do 400/415 padrão. O plugin também aceita qualquer content-type como texto e tenta `JSON.parse`.

### `GET /api/partner/tickets/:ticketId` → 200
`{ "ticketId", "code", "eventId", "status", "checkedIn" }` para ticket de qualquer canal; inexistente → `404 {"error":"ticket_not_found"}`.

## Concorrência
Nada a fazer aqui além de chamar `purchaseTicket` (o lock é de F03). O pool de conexões aguenta 30 requisições simultâneas; o teste e o `scripts/burst.sh` provam.

## `scripts/burst.sh <eventId> [n=30]`
Executa exatamente o comando do passo 15 do fluxo do avaliador e imprime `sort | uniq -c`.

## Testes
Integração (`app.inject`): 401 nas três rotas (sem chave/chave errada); formato exato dos campos; ordem 422→404→409 (ex.: corpo inválido em evento inexistente → 422); ticket inexistente; concorrência via HTTP (2 eventos novos × 30 requisições em paralelo → 5×202 + 25×409).
