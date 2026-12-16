# F05 — API de parceiros · Contrato

## Pré-requisitos
- `./scripts/up.sh` no commit avaliado (modo padrão). `API=http://localhost:3000`, `KEY=catraca-partner-key` (README).
- Eventos criados e publicados pelo organizador A na área `/org` (F02).

## Itens
| ID | Verificação | Esperado |
|---|---|---|
| C05-01 | As três rotas sem `X-Api-Key` e com `X-Api-Key: errada` (`curl -s -w ' %{http_code}'`) | 6 × `{"error":"unauthorized"} 401` |
| C05-02 | A cria E1 (lotação 2, R$ 100,00) **sem publicar**; `GET /api/partner/events`; `POST .../E1/purchases` válido | E1 ausente da lista; compra → `404 {"error":"event_not_available"}` |
| C05-03 | A publica E1; `GET /api/partner/events` | item com exatamente `id`, `name`, `startsAt` (ISO com `-03:00`), `priceCents: 10000`, `availableSeats: 2` |
| C05-04 | `POST .../E1/purchases` `{"buyerEmail":"t1@example.com","cardNumber":"4000000000000001"}` | `202 {"ticketId":"tkt_...","code":"<8>","status":"pending"}`; em ≤ 5 s, `GET /tickets/<id>` → `confirmed`, `checkedIn: false` |
| C05-05 | Compra com `4000000000000004` (T2); listagem logo depois | `202 pending`; E1 com `availableSeats: 0` |
| C05-06 | Antes de 30 s: compra com `...0001` | `409 {"error":"sold_out"}` |
| C05-07 | 45 s após C05-05: `GET /tickets/$T2`; listagem | `declined`; `availableSeats: 1` |
| C05-08 | Com 1 vaga ocupada confirmada + 1 livre, A tenta lotação abaixo do ocupado na gestão; depois muda preço para R$ 150,00 e lotação para 3; listagem | redução rejeitada; mudança aceita; `priceCents: 15000`, `availableSeats` = 3 − ocupadas |
| C05-09 | `{"buyerEmail":"x@y.com","cardNumber":"123"}`, `{"cardNumber":"4000000000000001"}`, `{"buyerEmail":"nao-email","cardNumber":"4000000000000001"}`, corpo `nao-json` | 4 × `422 {"error":"invalid_request"}` |
| C05-10 | Corpo inválido em evento inexistente; corpo válido em evento inexistente; corpo válido em evento lotado | `422`; `404 event_not_available`; `409 sold_out` (ordem respeitada) |
| C05-11 | `GET /tickets/tkt_naoexiste` com chave | `404 {"error":"ticket_not_found"}` |
| C05-12 | Ticket com `channel='web'` (CLI de F03, já que F04 é paralela) consultado pela API | `200` com os 5 campos |
| C05-13 | Dois eventos novos com lotação 5: `./scripts/burst.sh <id>` em cada um | cada saída: `5 202` e `25 409` |
| C05-14 | `./scripts/test.sh tests/partner.test.ts` | passa |

## Mapeamento critério → itens
| Critério | Itens |
|---|---|
| F05-AC01 | C05-01 |
| F05-AC02 | C05-02, C05-03 |
| F05-AC03 | C05-04 |
| F05-AC04 | C05-09, C05-10 |
| F05-AC05 | C05-04, C05-11, C05-12 |
| F05-AC06 | C05-13, C05-14 |
| X06 (F01→F05) | C05-03, C05-04 |
| X07 (F02→F05) | C05-02, C05-03, C05-08 |
| X08 (F03→F05) | C05-04, C05-05, C05-06, C05-07 |
