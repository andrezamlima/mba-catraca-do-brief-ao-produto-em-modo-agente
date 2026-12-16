# F03 — Núcleo de compra & gateway · Contrato

## Pré-requisitos
- `./scripts/up.sh` no commit avaliado (modo padrão, `GATEWAY_DELAY_SCALE` não definido).
- Evento publicado criado via psql (F02 pode não estar na branch):
  `docker compose exec db psql -U catraca -c "insert into events(id,organizer_id,name,starts_at,venue,capacity,price_cents,status) select 'evt_f03a', id, 'F03 A', now()+interval '30 days', 'Bar', 2, 10000, 'published' from users where email='orga@catraca.dev'"`
- Atalhos: `P="docker compose exec -T app node dist/cli/purchase.js"`, `T="docker compose exec -T app node dist/cli/ticket.js"`, `S="docker compose exec -T app node dist/cli/seats.js"`.

## Itens
| ID | Verificação | Esperado |
|---|---|---|
| C03-01 | `time $P evt_f03a a@x.com 4000000000000001` | retorna em < 1 s `{"ok":true,"ticket":{"status":"pending","code":<8 chars [A-Y2-9]>}}` |
| C03-02 | `$T <ticket de C03-01>` a cada 1 s | `confirmed` entre 2 e 5 s após a compra |
| C03-03 | `$P evt_f03a b@x.com 4000000000000004`; `$S evt_f03a` logo depois | ticket `pending`; `occupied` 2, `available` 0 |
| C03-04 | Com o evento lotado, `$P evt_f03a c@x.com 4000000000000001` | `{"ok":false,"error":"sold_out"}`; nenhum ticket novo |
| C03-05 | 45 s após C03-03: `$T` e `$S` | ticket `declined`; `available` 1 |
| C03-06 | `$P evt_f03a x 123`; `$P evt_inexistente d@x.com 123`; `$P evt_inexistente d@x.com 4000000000000001` | `invalid_request`; `invalid_request` (validação antes do evento); `event_not_available` |
| C03-07 | Evento `draft` via psql + `$P` | `event_not_available` |
| C03-08 | `./scripts/test.sh tests/gateway.test.ts` | finais 0001/0002/0003/0004/outro → resultados e faixas de atraso do brief |
| C03-09 | `./scripts/test.sh tests/purchases.concurrency.test.ts` rodado 3 vezes | 10 rodadas × (5 ok + 25 sold_out) em cada execução; exit 0 |
| C03-10 | `./scripts/test.sh tests/gateway.worker.test.ts` | caso "ticket cancelado antes da resposta permanece cancelado" e "refunded permanece refunded" passam |
| C03-11 | Mudar `price_cents` do evento via psql para 15000, comprar, consultar os dois tickets | ticket antigo 10000, novo 15000 |
| C03-12 | Comprar com 0003, `docker compose restart app` em seguida, consultar após 45 s | ticket `confirmed` (não fica pendente para sempre) |
| C03-13 | `psql -c "select code, count(*) from tickets group by code having count(*)>1"` após C03-09 | 0 linhas; `\d tickets` mostra `UNIQUE(code)` e o CHECK de status |

## Mapeamento critério → itens
| Critério | Itens |
|---|---|
| F03-AC01 | C03-01 |
| F03-AC02 | C03-06 |
| F03-AC03 | C03-02, C03-05, C03-08, C03-12 |
| F03-AC04 | C03-03, C03-05 |
| F03-AC05 | C03-04, C03-09 |
| F03-AC06 | C03-10 |
| F03-AC07 | C03-11 |
| F03-AC08 | C03-12 |
| X02 (F01→F03) | C03-01, C03-07, C03-13 |
