# F03 — Núcleo de compra & gateway · Spec

**Wave:** W2 (paralela com F02) · **Consome:** F01 (schema, `db.withTx`, `ids`) · **Provê:** `domain/purchases`, `domain/tickets`, `domain/gateway`, worker
**Critérios do PRD:** F03-AC01..AC08, X02

F03 não tem tela nem rota HTTP. Ela expõe funções de domínio que a vitrine (F04), a API (F05), o painel/check-in (F06) e o cancelamento (F07) consomem. Para ser verificável por comando, ela traz um CLI de diagnóstico.

## `src/domain/purchases.ts`
```ts
type PurchaseInput = { eventId: string; buyerEmail: unknown; cardNumber: unknown; userId?: string; channel: 'web' | 'partner' }
type PurchaseResult =
  | { ok: true; ticket: { id: string; code: string; status: 'pending'; eventId: string } }
  | { ok: false; error: 'invalid_request' | 'event_not_available' | 'sold_out' }
purchaseTicket(input): Promise<PurchaseResult>
```
Ordem (igual ao contrato da API):
1. **Validação** (sem tocar no banco): `buyerEmail` string com formato de e-mail; `cardNumber` string que casa `/^\d{16}$/` → senão `invalid_request`.
2. `withTx`: `SELECT id, status, capacity, price_cents FROM events WHERE id=$1 FOR UPDATE`. Inexistente ou `status <> 'published'` → `event_not_available`.
3. `SELECT count(*) FROM tickets WHERE event_id=$1 AND status IN ('pending','confirmed')`; se `>= capacity` → `sold_out` (ROLLBACK, nada criado).
4. `INSERT tickets(status='pending', price_cents=<preço atual>, code=newTicketCode(), channel, user_id, buyer_email)`; em colisão de `code` (23505), repete com outro código (até 5 tentativas).
5. `INSERT payment_attempts(ticket_id, outcome, due_at = now() + delay)`, a partir de `simulateGateway(cardNumber)`.
6. COMMIT e retorna sem esperar o gateway (R06).

### Por que isso garante R07
O `FOR UPDATE` na linha do evento serializa todas as transações que compram (ou mudam a lotação, em F02, ou cancelam, em F07) o mesmo evento. A contagem e o insert acontecem com o lock segurado, então nenhuma compra concorrente enxerga uma contagem desatualizada. Eventos diferentes não se bloqueiam. O pool do `pg` (máx. 20 conexões) enfileira o excedente sem erro.

## `src/domain/gateway.ts`
| Final | Resultado | Atraso (ms) |
|---|---|---|
| `0001` | approved | 2000–4000 |
| `0002` | declined | 2000–4000 |
| `0003` | approved | 30000–37000 |
| `0004` | declined | 30000–37000 |
| outro | declined | 2000–4000 |
Os intervalos ficam dentro do brief (2–5 s / 30–40 s), com folga para o polling. O atraso é multiplicado por `GATEWAY_DELAY_SCALE` (default `1`; os testes usam `0.01`).

## Worker (`src/domain/gatewayWorker.ts`)
- `processDueAttempts()`: em `withTx`, `SELECT ... FROM payment_attempts WHERE processed_at IS NULL AND due_at <= now() ORDER BY due_at LIMIT 100 FOR UPDATE SKIP LOCKED`; para cada um, `UPDATE tickets SET status = (approved ? 'confirmed' : 'declined'), updated_at=now() WHERE id=$1 AND status='pending'` e `processed_at=now()`.
- **Guard `AND status='pending'`**: resposta que chega depois do cancelamento (ticket já `cancelled`/`refunded`) não muda nada (R11). Recusa libera a vaga automaticamente, porque `declined` não conta como ocupada (R08).
- `startGatewayWorker()` roda `processDueAttempts` a cada 250 ms (`setInterval`, sem sobreposição). Chamado em `main.ts`. Como as tentativas estão no banco, um restart só retoma o processamento (F03-AC08).

## `src/domain/tickets.ts`
```ts
getTicket(id): Promise<TicketRow | null>
getTicketByCode(code): Promise<TicketRow | null>
listTicketsForUser(userId): Promise<(TicketRow & { eventName, eventStartsAt })[]>
seatStats(eventId, client?): Promise<{ capacity, occupied, available }>   // available = 0 se cancelled
STATUS_LABEL = { pending:'pendente', confirmed:'confirmado', declined:'recusado', cancelled:'cancelado', refunded:'estornado' }
```

## CLI de diagnóstico (`src/cli/`)
- `docker compose exec app node dist/cli/purchase.js <eventId> <email> <card>` → imprime o `PurchaseResult` em JSON. Grava `channel='web'`, sem `user_id`, para simular "outro canal" nos contratos de F04–F06.
- `docker compose exec app node dist/cli/ticket.js <ticketId>` → imprime o ticket em JSON.
- `docker compose exec app node dist/cli/seats.js <eventId>` → imprime `seatStats`.

## Testes
- Unitários do gateway (finais e faixas de atraso).
- Integração: ordem de validação; sold_out; preço copiado; worker confirma/recusa; guard de status; recusa libera vaga.
- **Concorrência:** para `i in 1..10`: cria evento publicado com lotação 5 e dispara `Promise.all` de 30 `purchaseTicket`; espera exatamente 5 `ok` e 25 `sold_out`, e `count(*)` de tickets = 5.
