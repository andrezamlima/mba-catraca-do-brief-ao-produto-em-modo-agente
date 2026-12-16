# F02 — Gestão de eventos · Spec

**Wave:** W2 (paralela com F03) · **Consome:** F01 (schema, `db`, `requireOrganizer`, layout) · **Provê:** área `/org`, página de gestão, `domain/events`
**Critérios do PRD:** F02-AC01..AC08, X01

## Rotas (`src/routes/org.ts`, todas com `requireOrganizer`)
| Método | Rota | Efeito |
|---|---|---|
| GET | `/org/events` | lista os eventos do organizador logado (nome, data, status) com link para a gestão |
| GET | `/org/events/new` | formulário de criação |
| POST | `/org/events` | cria como `draft` → 302 `/org/events/:id` |
| GET | `/org/events/:id` | **página de gestão** (R04): dados, formulário de edição, botão Publicar e os slots `partials/checkin`, `partials/dashboard`, `partials/cancel` |
| POST | `/org/events/:id` | edita |
| POST | `/org/events/:id/publish` | `draft` → `published` |

Evento inexistente **ou de outro organizador** → `404` com a página "Evento não encontrado", sem nenhum dado do evento (R13). Vale para GET e para todos os POST em `/org/events/:id/*`, inclusive os que F06/F07 vão acrescentar: elas usam `getOwnedEvent`.

## Validação (R01, R03)
- `name`, `venue`: obrigatórios, sem espaços nas pontas, ≤ 200 caracteres.
- `startsAt`: `datetime-local` interpretado em `America/Sao_Paulo`; precisa ser `> now()` **ao criar e ao editar**.
- `capacity`: inteiro ≥ 1.
- `price`: reais, aceita `100`, `100,00`, `100.00`, `1.234,56`; convertido para `price_cents` inteiro > 0.
- Edição só se `status <> 'cancelled'` (senão 409 "Evento cancelado não pode ser editado"). A regra completa de R11 é de F07; F02 já recusa no servidor.
- **Lotação (R03):** a edição roda em `withTx`: `SELECT ... FROM events WHERE id=$1 AND organizer_id=$2 FOR UPDATE`, conta `tickets` com `status IN ('pending','confirmed')`, e rejeita `capacity < ocupadas` com "A lotação não pode ser menor que as vagas ocupadas (N)". O lock é o mesmo que a compra (F03) usa, então uma compra concorrente não fura a checagem.
- Preço novo só afeta compras futuras, porque F03 copia `price_cents` para o ingresso.
- Erros re-renderizam o formulário com mensagem e os valores digitados (HTTP 422).

## `src/domain/events.ts` (provido para F04/F05/F06/F07)
```ts
type EventRow = { id, organizerId, name, startsAt: Date, venue, capacity, priceCents, status, cancelledAt }
listOnSaleEvents(): Promise<EventRow[]>              // status='published', ordenado por starts_at
getOnSaleEvent(id): Promise<EventRow | null>         // null se draft/cancelled/inexistente
getOwnedEvent(id, organizerId): Promise<EventRow | null>
listOwnedEvents(organizerId): Promise<EventRow[]>
createEvent(organizerId, input) / updateEvent(id, organizerId, input) / publishEvent(id, organizerId)
formatStartsAtIso(date): string                     // '2026-12-05T21:00:00-03:00'
```
`publishEvent` só aceita `draft` (republicar cancelado → erro, reforçado em F07).

## Página de gestão
Seções na ordem: Dados do evento (status com rótulo Rascunho/Publicado/Cancelado), Editar, Publicar (se rascunho), `<%- include('partials/checkin') %>`, `<%- include('partials/dashboard') %>`, `<%- include('partials/cancel') %>`. F02 cria os três partials vazios; F06/F07 os preenchem.

## Testes
Integração com `app.inject`: criar (válido/inválido/passado), editar (passado, lotação abaixo das ocupadas com tickets inseridos direto como fixture, aumento, preço), publicar, isolamento A×B (lista, GET, POST), visitante/participante.
