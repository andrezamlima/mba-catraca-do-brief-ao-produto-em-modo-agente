# PRD — Catraca MVP

> Fonte: brief da fundadora ([`docs/BRIEF.md`](BRIEF.md), regras R01–R13). Este PRD divide o produto em features, declara o que cada uma provê e consome, define o grafo de dependências e as waves, e fixa os critérios de aceite (por feature e cross-feature) que os contratos vão mapear.

## 1. Visão

A Catraca vende ingressos para eventos pequenos. Organizadores (vindos da seed) criam e operam eventos; participantes se cadastram e compram pela vitrine; parceiros compram pela API com chave. O pagamento passa por um gateway simulado e assíncrono. O que importa é que as regras valham **quando as features se encontram**: lotação sob concorrência, cancelamento que alcança check-in, painel e API, e um painel que não conta estorno como receita.

## 2. Glossário e convenções compartilhadas

| Termo | Definição |
|---|---|
| Status do evento | `draft` (rascunho) → `published` (publicado) → `cancelled` (cancelado). Cancelado é terminal. |
| Status do ingresso | `pending`, `confirmed`, `declined`, `cancelled`, `refunded` (rótulos: pendente, confirmado, recusado, cancelado, estornado). |
| `checkedIn` | booleano à parte; não é status. |
| Vagas ocupadas | ingressos `pending` + `confirmed` do evento (R05). |
| Vagas disponíveis | `capacity − ocupadas`; em evento cancelado, 0 (R05). |
| À venda | evento `published` (portanto não cancelado) (R02). |
| Preço pago | `tickets.price_cents`, copiado do evento no momento da compra (R03). |
| `$WEB` / `$API` | `http://localhost:3000` (mesma app). |

Módulos de domínio compartilhados (contratos de código entre features) ficam em `src/domain/`. As assinaturas estão nas specs de quem provê.

## 3. Features

| ID | Feature | Wave | Provê | Consome |
|---|---|---|---|---|
| **F01** | Fundação & harness | W1 | Schema completo (users, events, tickets, payment_attempts, sessions), `db.withTx`, autenticação (cadastro/login/logout de participante, login de organizador), guards `requireOrganizer`/`requireParticipant`, layout base, seed idempotente, scripts `up/down/gates`, infraestrutura de testes, `AGENTS.md` | — |
| **F02** | Gestão de eventos | W2 | Área `/org`: lista dos próprios eventos, criar/editar/publicar, página de gestão `/org/events/:id` com slots para check-in, painel e cancelamento; `domain/events`: `listOnSaleEvents()`, `getOnSaleEvent(id)`, `getOwnedEvent(id, organizerId)` | F01 |
| **F03** | Núcleo de compra & gateway | W2 | `domain/purchases`: `purchaseTicket()` com validação na ordem do contrato da API e lotação garantida sob concorrência; `seatStats(eventId)`; gateway simulado; worker assíncrono com transição guardada (`... WHERE status='pending'`); geração de código único | F01 |
| **F04** | Vitrine & Meus ingressos | W3 | Vitrine pública, página do evento com compra pelo participante, mensagem `Ingressos esgotados`, página "Meus ingressos" | F01, F02, F03 |
| **F05** | API de parceiros | W3 | `GET /api/partner/events`, `POST /api/partner/events/:id/purchases`, `GET /api/partner/tickets/:id`, autenticação por `X-Api-Key` | F01, F02, F03 |
| **F06** | Check-in & Painel | W3 | Check-in por código na página de gestão (5 mensagens de R10) e painel com 6 números (R12) | F02, F03 |
| **F07** | Cancelamento | W4 | Cancelar evento publicado (irreversível), estorno/cancelamento dos ingressos, bloqueio de edição/republicação | F02, F03, F05, F06 |

## 4. Grafo de dependências e waves

```mermaid
graph LR
  F01 --> F02
  F01 --> F03
  F01 --> F04
  F01 --> F05
  F02 --> F04
  F03 --> F04
  F02 --> F05
  F03 --> F05
  F02 --> F06
  F03 --> F06
  F02 --> F07
  F03 --> F07
  F05 --> F07
  F06 --> F07
```

| Wave | Features | Modo |
|---|---|---|
| W1 | F01 | sequencial |
| **W2** | **F02 ‖ F03** | **paralela** (worktrees, PRs separados) |
| **W3** | **F04 ‖ F05 ‖ F06** | **paralela** (worktrees, PRs separados) |
| W4 | F07 | sequencial |

F02 e F03 não dependem entre si porque o schema inteiro nasce em F01. F04, F05 e F06 não dependem entre si; a integração entre elas (compra pela API aparecendo no painel/check-in) é verificada em F07, que vem depois de todas.

## 5. Critérios de aceite por feature

### F01 — Fundação & harness
- **F01-AC01** Em um clone limpo, `./scripts/up.sh` deixa `$WEB` respondendo com a seed carregada, sem outro passo.
- **F01-AC02** `./scripts/down.sh` encerra tudo: a porta 3000 não responde e `docker ps` não lista containers do projeto.
- **F01-AC03** Subir de novo após derrubar funciona sem erro, e a seed roda de novo sem duplicar nem falhar.
- **F01-AC04** A seed cria organizador A, organizador B e um participante, com as credenciais do README; o login de cada um funciona.
- **F01-AC05** Um participante novo se cadastra (nome, e-mail, senha), entra e sai; e-mail duplicado é rejeitado.
- **F01-AC06** `./scripts/gates.sh` roda lint, typecheck e testes automatizados e termina com código 0.
- **F01-AC07** (R13) Visitante que acessa `/org/...` é levado ao login; participante logado recebe 403 em `/org/...`.
- **F01-AC08** O modo padrão sobe sem nenhuma chave de pagamento (gateway simulado).
- **F01-AC09** `AGENTS.md` na raiz contém os comandos de subir, derrubar e gates, as regras do projeto e o mapa dos artefatos; `CLAUDE.md` aponta para ele.

### F02 — Gestão de eventos
- **F02-AC01** (R01) O organizador cria um evento com nome, data/hora, local, lotação (inteiro ≥ 1) e preço em reais (> 0); valores inválidos são rejeitados com mensagem.
- **F02-AC02** (R01) Data de início no passado é rejeitada ao criar e ao editar.
- **F02-AC03** (R02) O evento nasce rascunho; o organizador publica pela página de gestão.
- **F02-AC04** (R04) Cada evento tem página de gestão em `/org/events/:id`, onde se edita e publica.
- **F02-AC05** (R03) Mudança de preço é aceita e persiste; aumento de lotação é aceito.
- **F02-AC06** (R13) A lista `/org/events` mostra só os eventos do organizador logado; abrir `/org/events/:id` de outro organizador responde 404 sem nenhum dado do evento (nome, números ou ingressos); POSTs de edição/publicação também respondem 404.
- **F02-AC07** (R02) `listOnSaleEvents()` retorna só eventos `published`; `getOnSaleEvent(id)` retorna nulo para rascunho, cancelado ou inexistente.
- **F02-AC08** (R03, R05) Reduzir a lotação abaixo das vagas ocupadas (ingressos `pending` + `confirmed`) é rejeitado com mensagem; reduzir até exatamente as ocupadas é aceito. A checagem trava a linha do evento, assim como a compra.

### F03 — Núcleo de compra & gateway
- **F03-AC01** (R06) `purchaseTicket()` cria um ingresso `pending` com código único de 8 caracteres e retorna sem esperar o gateway.
- **F03-AC02** (R06) Cartão que não tem exatamente 16 dígitos, e-mail mal formado ou campo faltando → `invalid_request`, sem criar ingresso; a validação é verificada antes da disponibilidade do evento e da vaga.
- **F03-AC03** (R08) Final `0001` → `confirmed` em 2 a 5 s; `0002` → `declined` em 2 a 5 s; `0003` → `confirmed` em 30 a 40 s; `0004` → `declined` em 30 a 40 s; qualquer outro final → `declined` em 2 a 5 s.
- **F03-AC04** (R05, R06) Ingresso pendente ocupa vaga; ao ser recusado, a vaga é liberada.
- **F03-AC05** (R07) Sem vaga, `purchaseTicket()` retorna `sold_out` sem criar ingresso. 30 compras simultâneas em evento com lotação 5 resultam em exatamente 5 criadas e 25 `sold_out`, repetido em pelo menos 10 eventos novos.
- **F03-AC06** (R08, R11) A transição do gateway só altera ingresso ainda `pending`: ingresso que estiver `cancelled`/`refunded` quando a resposta chega permanece como está.
- **F03-AC07** (R03) O ingresso guarda o preço do evento no momento da compra.
- **F03-AC08** O gateway é persistido no banco: reiniciar a app com ingressos pendentes não os deixa pendentes para sempre.

### F04 — Vitrine & Meus ingressos
- **F04-AC01** (R02) A vitrine `/` (sem login) lista só eventos publicados e não cancelados.
- **F04-AC02** (R06, R09) O participante logado compra na página do evento com o número do cartão; o ingresso aparece em "Meus ingressos" com evento, status (rótulo em português) e código.
- **F04-AC03** (R07) Sem vaga, a página do evento exibe `Ingressos esgotados` no lugar da compra, e uma tentativa de compra sem vaga também responde `Ingressos esgotados`.
- **F04-AC04** Visitante que tenta comprar é levado ao login; cartão inválido mostra erro sem criar ingresso.
- **F04-AC05** (R09) "Meus ingressos" mostra só os ingressos do participante logado.

### F05 — API de parceiros
- **F05-AC01** Sem `X-Api-Key` ou com chave inválida, as três rotas respondem `401 {"error":"unauthorized"}`.
- **F05-AC02** (R02, R05) `GET /api/partner/events` lista só eventos à venda com `id`, `name`, `startsAt` (ISO 8601 com offset), `priceCents`, `availableSeats`.
- **F05-AC03** (R06) `POST .../purchases` válido responde `202 {"ticketId","code","status":"pending"}`.
- **F05-AC04** Erros de compra na ordem: `422 invalid_request` → `404 event_not_available` → `409 sold_out`.
- **F05-AC05** (R09) `GET /api/partner/tickets/:id` responde `{ticketId, code, eventId, status, checkedIn}` para ingresso de qualquer canal; inexistente → `404 {"error":"ticket_not_found"}`.
- **F05-AC06** (R07) 30 POSTs simultâneos pela API em evento com lotação 5 → exatamente 5 × `202` e 25 × `409`, em duas rodadas com eventos novos.

### F06 — Check-in & Painel
- **F06-AC01** (R10) Na página de gestão, o check-in exibe, em ordem de precedência: `Ingresso inválido para este evento`, `Evento cancelado`, `Ingresso não confirmado`, `Ingresso já utilizado`, `Entrada liberada`.
- **F06-AC02** (R10) Código de ingresso de outro evento (inclusive de outro organizador) resulta em `Ingresso inválido para este evento`.
- **F06-AC03** (R12) O painel mostra Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita (R$) e Estornados conforme as definições de R12.
- **F06-AC04** (R03, R12) A receita soma o preço pago em cada ingresso confirmado; após mudança de preço, compras antigas mantêm o preço antigo.
- **F06-AC05** (R10) Check-in simultâneo do mesmo código libera a entrada uma única vez.

### F07 — Cancelamento
- **F07-AC01** (R11) O organizador cancela um evento publicado pela página de gestão; rascunho não é cancelável (fora do fluxo) e o cancelamento é irreversível.
- **F07-AC02** (R11) Após o cancelamento, confirmados passam a `refunded` e pendentes a `cancelled` em até 10 s.
- **F07-AC03** (R11) Evento cancelado não pode ser editado nem republicado (servidor rejeita, não só a UI esconde).
- **F07-AC04** (R11, R05) Evento cancelado tem 0 vagas disponíveis no painel.

## 6. Critérios cross-feature

Cada dependência do grafo tem pelo menos um critério. A coluna "Contrato" indica onde o critério é mapeado.

| ID | Aresta | Critério | Regras | Contrato |
|---|---|---|---|---|
| X01 | F01→F02 | Organizador da seed entra e acessa `/org/events`; organizador B não vê eventos de A na lista nem pelo endereço direto; participante e visitante não acessam a página de gestão de A. | R13 | F02 |
| X02 | F01→F03 | `purchaseTicket()` grava no schema de F01 e respeita as constraints (código único, status válido), dentro de `withTx`. | R06, R09 | F03 |
| X03 | F01→F04 | Participante criado pelo cadastro de F01 compra na vitrine e vê o ingresso em "Meus ingressos"; outro participante não o vê. | R09 | F04 |
| X04 | F02→F04 | Evento criado em F02 não aparece na vitrine enquanto rascunho e aparece após publicado. | R02 | F04 |
| X05 | F03→F04 | Compra pela vitrine nasce `pendente`, fica `confirmado` em até 5 s com final 0001 (recarregando "Meus ingressos"); compra pendente de outro canal ocupa vaga e a vitrine mostra `Ingressos esgotados`. | R05, R06, R07, R08 | F04 |
| X06 | F01→F05 | A chave de parceiro da seed/README autentica as três rotas. | — | F05 |
| X07 | F02→F05 | Rascunho fora da listagem da API e compra em rascunho → `404 event_not_available`; publicado aparece com `priceCents` e `availableSeats` corretos; com vagas ocupadas por compras da API, reduzir a lotação abaixo delas na página de gestão é rejeitado, aumentar é aceito e `availableSeats` reflete a nova lotação e o novo preço. | R02, R03, R05 | F05 |
| X08 | F03→F05 | Compra pela API com final 0004 deixa `availableSeats` reduzido enquanto pendente; após a recusa (~30–40 s) a vaga volta; compra 0001 fica `confirmed` em até 5 s. | R05, R06, R08 | F05 |
| X09 | F02→F06 | Check-in e painel aparecem na página de gestão de F02; organizador B não vê o painel de A pelo endereço direto. | R04, R13 | F06 |
| X10 | F03→F06 | Painel reflete os estados produzidos por F03: pendente conta em Pendentes e ocupa vaga; recusado não conta; receita usa `price_cents` de cada compra; `Ingresso não confirmado` para pendente/recusado. | R03, R05, R10, R12 | F06 |
| X11 | F02→F07 | Cancelado sai da vitrine e da listagem; página de gestão não permite editar nem republicar. | R02, R11 | F07 |
| X12 | F03→F07 | Resposta do gateway que chega após o cancelamento não altera ingresso `cancelled` (pendente com final 0003, aguardar 45 s). | R08, R11 | F07 |
| X13 | F05→F07 | Compra pela API de evento cancelado → `404 event_not_available`; consulta de ticket comprado pela API mostra `refunded`/`cancelled`. | R11 | F07 |
| X14 | F06→F07 | Check-in de código válido em evento cancelado → `Evento cancelado`; painel do cancelado: Confirmados 0, Pendentes 0, Check-ins 0, Vagas 0, Receita R$ 0,00, Estornados = número de confirmados antes do cancelamento. | R10, R11, R12 | F07 |
| X15 | F05→F07 (integração F05+F06) | Ingresso comprado pela API conta no painel e é aceito no check-in (`Entrada liberada`) como os da vitrine; código de evento de outro organizador → `Ingresso inválido para este evento`. | R10, R12, R13 | F07 |

## 7. Rastreabilidade R01–R13

| Regra | Critérios |
|---|---|
| R01 | F02-AC01, F02-AC02 |
| R02 | F02-AC03, F02-AC07, F04-AC01, F05-AC02, X04, X07, X11 |
| R03 | F02-AC05, F02-AC08, F03-AC07, F06-AC04, X07, X10 |
| R04 | F02-AC04, X09 |
| R05 | F02-AC08, F03-AC04, F05-AC02, F07-AC04, X05, X07, X08, X10 |
| R06 | F03-AC01, F03-AC02, F04-AC02, F05-AC03, X02, X05, X08 |
| R07 | F03-AC05, F04-AC03, F05-AC06, X05 |
| R08 | F03-AC03, F03-AC06, X05, X08, X12 |
| R09 | F04-AC02, F04-AC05, F05-AC05, X02, X03 |
| R10 | F06-AC01, F06-AC02, F06-AC05, X10, X14, X15 |
| R11 | F03-AC06, F07-AC01..AC04, X11, X12, X13, X14 |
| R12 | F06-AC03, F06-AC04, X10, X14, X15 |
| R13 | F01-AC07, F02-AC06, X01, X09, X15 |

## 8. Fora de escopo
- Deploy e qualquer ambiente além do local.
- Gateway de pagamento real, e-mail e notificações.
- App mobile e qualidade visual.
- Cadastro de organizador pelo produto (só via seed).
- Mais de um ingresso por compra, mapa de assentos, cancelamento ou transferência de ingresso pelo participante.
- Atualização em tempo real (recarregar a página basta).
- Fusos horários múltiplos: a app opera em `America/Sao_Paulo`.
- Despublicar evento (voltar a rascunho) e excluir evento.
- Recuperação de senha.
