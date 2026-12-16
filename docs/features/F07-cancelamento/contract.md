# F07 — Cancelamento · Contrato

## Pré-requisitos
- `./scripts/up.sh` no commit avaliado (modo padrão). `WEB=API=http://localhost:3000`, `KEY=catraca-partner-key`.
- Cookies de A (`a.jar`) e B (`b.jar`). Compras pela **API de parceiros** (F05), não pelo CLI.

## Itens
| ID | Verificação | Esperado |
|---|---|---|
| C07-01 | A cria e publica E3 (lotação 5, R$ 50,00); API compra `...0003` (T5) e logo depois `...0001` (T6, código C6); espera T6 `confirmed` | T5 `pending`, T6 `confirmed` |
| C07-02 | Antes de 30 s de T5: A faz `POST /org/events/<E3>/cancel` | 302; gestão mostra "Evento cancelado" |
| C07-03 | Até 10 s depois: `GET /api/partner/tickets/$T6` e `$T5` | `refunded` e `cancelled` |
| C07-04 | `GET /` e `GET /api/partner/events` | E3 ausente nos dois |
| C07-05 | `POST /api/partner/events/<E3>/purchases` válido | `404 {"error":"event_not_available"}` |
| C07-06 | Gestão de E3: sem formulários de editar/publicar/cancelar; `POST /org/events/<E3>` (edição) e `POST .../publish` | HTML sem os formulários; os dois POST → 409, evento inalterado |
| C07-07 | `POST .../cancel` de novo | 409; nada muda |
| C07-08 | 45 s após T5: `GET /tickets/$T5` | continua `cancelled` |
| C07-09 | Check-in de C6 em E3 | `Evento cancelado` |
| C07-10 | Painel de E3 | Confirmados 0, Pendentes 0, Check-ins 0, Vagas 0, Receita R$ 0,00, Estornados 1 |
| C07-11 | B: `POST /org/events/<E3>/cancel` em evento publicado de A (novo E7) | 404; E7 continua publicado |
| C07-12 | A cria/publica E8 (lotação 3); compra API `...0001` (código C8), confirma; painel de E8; check-in de C8 | Confirmados 1, Receita do preço de E8; `Entrada liberada`; `GET /tickets` mostra `checkedIn: true` |
| C07-13 | B cria/publica E9, compra pela API (C9); A faz check-in de C9 em E8 | `Ingresso inválido para este evento` |
| C07-14 | Rascunho: `POST .../cancel` em evento draft | 409 (só publicado é cancelável) |
| C07-15 | `./scripts/test.sh tests/cancel.test.ts` | passa, inclusive a corrida compra × cancelamento e a resposta tardia |
| C07-16 | `./scripts/evaluator-flow.sh` | todos os passos PASS |

## Mapeamento critério → itens
| Critério | Itens |
|---|---|
| F07-AC01 | C07-02, C07-07, C07-14 |
| F07-AC02 | C07-03 |
| F07-AC03 | C07-06 |
| F07-AC04 | C07-10 |
| X11 (F02→F07) | C07-04, C07-06 |
| X12 (F03→F07) | C07-08, C07-15 |
| X13 (F05→F07) | C07-03, C07-05 |
| X14 (F06→F07) | C07-09, C07-10 |
| X15 (F05+F06→F07) | C07-12, C07-13, C07-16 |
