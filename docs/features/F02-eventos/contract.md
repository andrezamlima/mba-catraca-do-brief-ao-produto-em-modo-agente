# F02 — Gestão de eventos · Contrato

## Pré-requisitos
- `./scripts/up.sh` no commit avaliado; `$WEB=http://localhost:3000`.
- Cookies: `curl -c a.jar -d 'email=orga@catraca.dev&password=catraca123' $WEB/login` (idem `b.jar` com orgb, `p.jar` com participante).
- Datas: `FUT=$(date -d '+1 month' +%Y-%m-%dT20:00)` (macOS: `date -v+1m`), `PAST=$(date -d '-1 day' +%Y-%m-%dT20:00)`.
- Para F02-AC08 (antes de F03 existir), ingressos ocupados são inseridos direto no banco: `docker compose exec db psql -U catraca -c "insert into tickets ..."` (o teste automatizado faz o mesmo).

## Itens
| ID | Verificação | Esperado |
|---|---|---|
| C02-01 | A: `POST /org/events` com nome, `startsAt=$FUT`, local, `capacity=2`, `price=100,00` | 302 para `/org/events/evt_...`; a página mostra status Rascunho e R$ 100,00 |
| C02-02 | A: criar com `capacity=0`, `price=0`, nome vazio | 422 com mensagens; nada criado |
| C02-03 | A: criar com `startsAt=$PAST` | 422 "data de início precisa estar no futuro"; nada criado |
| C02-04 | A: editar o evento de C02-01 com `startsAt=$PAST` | 422; data inalterada |
| C02-05 | A: `POST /org/events/:id/publish`; recarregar a gestão | status Publicado |
| C02-06 | A: editar preço para `150,00` e lotação para `3` | 302; página mostra R$ 150,00 e lotação 3 |
| C02-07 | Com 2 ingressos `pending`/`confirmed` no evento (fixture), editar lotação para 1; depois para 2 | 1 → 422 "não pode ser menor que as vagas ocupadas (2)"; 2 → aceito |
| C02-08 | `GET /org/events` como A e como B | A vê o evento; o HTML de B não contém o nome dele |
| C02-09 | B: `GET /org/events/<id de A>`, `POST /org/events/<id>`, `POST .../publish` | 404 "Evento não encontrado"; corpo sem nome, local, números ou códigos do evento; evento inalterado |
| C02-10 | Participante e visitante: `GET /org/events/<id de A>` | participante 403; visitante 302 `/login`; nenhum dado do evento |
| C02-11 | Teste automatizado `events.domain.test.ts` (via `./scripts/gates.sh`) | `listOnSaleEvents` só retorna published; `getOnSaleEvent` null para draft/cancelled/inexistente |
| C02-12 | Página de gestão contém as âncoras `#checkin`, `#dashboard`, `#cancel` (partials) | presentes |

## Mapeamento critério → itens
| Critério | Itens |
|---|---|
| F02-AC01 | C02-01, C02-02 |
| F02-AC02 | C02-03, C02-04 |
| F02-AC03 | C02-01, C02-05 |
| F02-AC04 | C02-01, C02-06, C02-12 |
| F02-AC05 | C02-06 |
| F02-AC06 | C02-08, C02-09 |
| F02-AC07 | C02-11 |
| F02-AC08 | C02-07 |
| X01 (F01→F02) | C02-08, C02-09, C02-10 |
