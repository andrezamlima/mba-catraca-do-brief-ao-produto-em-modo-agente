# F06 — Check-in & Painel · Spec

**Wave:** W3 (paralela com F04 e F05) · **Consome:** F02 (página de gestão, `getOwnedEvent`, partials, `formatBRL`), F03 (tickets, `seatStats`, `getTicketByCode`)
**Critérios do PRD:** F06-AC01..AC05, X09, X10

## Check-in (R10)
Rota: `POST /org/events/:id/checkin` (`requireOrganizer` + `getOwnedEvent`, senão 404 genérico). Corpo: `code`. Re-renderiza a página de gestão (200) com a mensagem em `#checkin-result`.

`domain/checkin.ts` → `checkIn(eventId, rawCode)`, em `withTx`:
```
code = rawCode.trim().toUpperCase()
t = SELECT * FROM tickets WHERE code=$1 FOR UPDATE
1. !t || t.event_id != eventId          → 'Ingresso inválido para este evento'
2. event.status = 'cancelled'           → 'Evento cancelado'
3. t.status != 'confirmed'              → 'Ingresso não confirmado'
4. t.checked_in                         → 'Ingresso já utilizado'
5. UPDATE tickets SET checked_in=true, checked_in_at=now() WHERE id=$1 AND checked_in=false
                                        → 'Entrada liberada'
```
O status do evento é lido dentro da transação. O `FOR UPDATE` no ticket mais o `WHERE checked_in=false` impedem dupla entrada em check-ins simultâneos (F06-AC05). As mensagens são constantes exportadas (`CHECKIN_MSG`) e usadas pelos testes.

O campo de check-in continua disponível em evento cancelado: vale a lista (o brief permite as duas formas; manter o campo simplifica).

## Painel (R12)
`domain/dashboard.ts` → `eventDashboard(eventId)`: uma consulta com `FILTER`:
| Número | Definição |
|---|---|
| Confirmados | `count(*) FILTER (WHERE status='confirmed')`, inclusive os já com check-in |
| Pendentes | `count(*) FILTER (WHERE status='pending')` |
| Check-ins | `count(*) FILTER (WHERE status='confirmed' AND checked_in)` |
| Vagas disponíveis | `seatStats(eventId).available` (0 se cancelado) |
| Receita | `coalesce(sum(price_cents) FILTER (WHERE status='confirmed'),0)` → `formatBRL` (`R$ 350,00`) |
| Estornados | `count(*) FILTER (WHERE status='refunded')` |
Conta todos os canais (web e partner). Recusados e cancelados não entram em nenhum número, exceto pelas vagas.

Partial `dashboard.ejs`: `<dl id="dashboard">` com `<dd id="dash-confirmed">`, `dash-pending`, `dash-checkins`, `dash-available`, `dash-revenue`, `dash-refunded`, e os rótulos do brief.

## Testes
Unitários/integração: cada mensagem de R10 na ordem (inclusive código de outro evento e evento cancelado via update direto); check-in concorrente (10 em paralelo → 1 liberada, 9 já utilizadas); painel com mix de status e preços diferentes; B não vê o painel de A (404).
