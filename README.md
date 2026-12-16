# Catraca — do brief ao produto em modo agente

MVP de venda de ingressos para eventos pequenos, construído por agentes com SDD (PRD → spec/plano/contrato por feature → implementação → avaliação independente).

## Como rodar
Pré-requisitos: Linux ou macOS (ou WSL), Docker com Compose v2, Git, Node.js LTS. A porta 3000 precisa estar livre. Nenhuma chave de pagamento é necessária: o modo padrão usa o gateway simulado.

```bash
./scripts/up.sh       # sobe app + banco, roda migrations e seed
./scripts/down.sh     # derruba tudo que a subida iniciou
./scripts/gates.sh    # lint + typecheck + testes automatizados
./scripts/evaluator-flow.sh  # passos de API do fluxo do avaliador (2–16) contra a app no ar (~2 min)
./scripts/burst.sh <eventId> # rajada de 30 compras simultâneas (passo 15)
```

## Endereços
- Produto (`$WEB`): http://localhost:3000
- API de parceiros (`$API`): http://localhost:3000 (rotas em `/api/partner/...`)

## Credenciais (seed)
| Papel | E-mail | Senha |
|---|---|---|
| Organizador A | `orga@catraca.dev` | `catraca123` |
| Organizador B | `orgb@catraca.dev` | `catraca123` |
| Participante | `participante@catraca.dev` | `catraca123` |

Chave de parceiro (`$KEY`, cabeçalho `X-Api-Key`): `catraca-partner-key`

## Mapa dos artefatos
| Artefato | Caminho |
|---|---|
| Brief | [docs/BRIEF.md](docs/BRIEF.md) |
| PRD | [docs/PRD.md](docs/PRD.md) |
| F01 Fundação & harness | [docs/features/F01-fundacao](docs/features/F01-fundacao) |
| F02 Gestão de eventos | [docs/features/F02-eventos](docs/features/F02-eventos) |
| F03 Núcleo de compra & gateway | [docs/features/F03-compra-gateway](docs/features/F03-compra-gateway) |
| F04 Vitrine & Meus ingressos | [docs/features/F04-vitrine](docs/features/F04-vitrine) |
| F05 API de parceiros | [docs/features/F05-api-parceiros](docs/features/F05-api-parceiros) |
| F06 Check-in & Painel | [docs/features/F06-checkin-painel](docs/features/F06-checkin-painel) |
| F07 Cancelamento | [docs/features/F07-cancelamento](docs/features/F07-cancelamento) |
| Relatórios de avaliação (o mais recente de cada feature) | [F01](docs/features/F01-fundacao/evaluations/2026-12-16-1749-3de1621.md) · [F02](docs/features/F02-eventos/evaluations/2026-12-16-1801-736a7bb.md) · [F03](docs/features/F03-compra-gateway/evaluations/2026-12-16-1803-7c0ab0b.md) · [F04](docs/features/F04-vitrine/evaluations/2026-12-16-1811-018f7cc.md) · [F05](docs/features/F05-api-parceiros/evaluations/2026-12-16-1812-274cf52.md) · [F06](docs/features/F06-checkin-painel/evaluations/2026-12-16-1813-1b53158.md) · [F07](docs/features/F07-cancelamento/evaluations/2026-12-16-1832-7412824.md) |
| Prompt do avaliador | [docs/evaluator-prompt.md](docs/evaluator-prompt.md) |
| Estado do projeto | [project-state.json](project-state.json) |
| Porta de entrada dos agentes | [AGENTS.md](AGENTS.md) |

### Waves e PRs
| Wave | Features | Modo | PRs |
|---|---|---|---|
| W1 | F01 | sequencial | [#1](https://github.com/andrezamlima/mba-catraca-do-brief-ao-produto-em-modo-agente/pull/1) |
| **W2** | **F02 ‖ F03** | **paralela** | [#2 F02](https://github.com/andrezamlima/mba-catraca-do-brief-ao-produto-em-modo-agente/pull/2) · [#3 F03](https://github.com/andrezamlima/mba-catraca-do-brief-ao-produto-em-modo-agente/pull/3) |
| **W3** | **F04 ‖ F05 ‖ F06** | **paralela** | [#4 F04](https://github.com/andrezamlima/mba-catraca-do-brief-ao-produto-em-modo-agente/pull/4) · [#5 F05](https://github.com/andrezamlima/mba-catraca-do-brief-ao-produto-em-modo-agente/pull/5) · [#6 F06](https://github.com/andrezamlima/mba-catraca-do-brief-ao-produto-em-modo-agente/pull/6) |
| W4 | F07 | sequencial | [#7](https://github.com/andrezamlima/mba-catraca-do-brief-ao-produto-em-modo-agente/pull/7) |

As waves paralelas rodaram em `git worktree` separadas (`../catraca-F0X`), com uma sessão do Claude Code em cada, ao mesmo tempo. Na lista de commits de cada PR, o primeiro commit é anterior ao último commit dos outros PRs da mesma wave:

| PR | Primeiro commit (UTC) | Último commit (UTC) |
|---|---|---|
| #2 F02 | 2026-12-16 20:53:14 | 21:04:10 |
| #3 F03 | 2026-12-16 20:53:12 | 21:04:52 |
| #4 F04 | 2026-12-16 21:05:54 | 21:12:09 |
| #5 F05 | 2026-12-16 21:05:58 | 21:14:04 |
| #6 F06 | 2026-12-16 21:06:13 | 21:14:44 |

Para conferir: `gh pr view <n> --json commits --jq '.commits | first, last | .committedDate'`.

## Decisões

### Stack e por quê
Node 22 + TypeScript + Fastify + EJS (páginas renderizadas no servidor, formulários HTML puros) + Postgres 16, tudo em Docker.
- **Roda na máquina do avaliador sem nada além de Docker.** Build, lint, typecheck e testes acontecem em containers.
- **Uma app só serve a web e a API de parceiros**, então `$WEB` e `$API` são o mesmo endereço.
- **Postgres** oferece lock de linha e transações, que é o que a regra R07 exige.
- **SQL puro, sem ORM:** os locks ficam explícitos e fáceis de revisar.
- **EJS sem SPA:** nenhum critério avalia design, e páginas server-rendered são fáceis de verificar por `curl`, tanto pelos agentes quanto pelo avaliador.

### Como R07 foi garantida sob concorrência
- **Lock na compra.** `purchaseTicket` ([src/domain/purchases.ts](src/domain/purchases.ts)) roda numa transação que começa com `SELECT ... FROM events WHERE id = $1 FOR UPDATE`. Com a linha do evento travada, ela conta os ingressos `pending` + `confirmed` e só insere o novo ingresso se a contagem for menor que a lotação. Compras simultâneas do mesmo evento ficam em fila nesse lock, então nenhuma enxerga uma contagem desatualizada. Eventos diferentes não se bloqueiam.
- **O mesmo lock nas outras operações.** A edição de lotação (R03), o check-in e o cancelamento travam o mesmo evento, sempre na mesma ordem: evento primeiro, depois ingressos. Isso evita deadlock.
- **Prova:**
  - `tests/purchases.concurrency.test.ts`: 10 eventos novos × 30 compras simultâneas, com exatamente 5 sucessos e 25 `sold_out` em cada um. O mesmo teste, rodado sem o `FOR UPDATE`, vendeu 20 ingressos para 5 lugares, ou seja, ele detecta a regressão.
  - `tests/partner.test.ts`: a mesma rajada pela API HTTP real.
  - `scripts/burst.sh`: o comando do passo 15. Rodado repetidas vezes, em eventos novos, contra a app real, sempre com `5 202` / `25 409`.
  - `tests/cancel.test.ts`: a corrida compra × cancelamento.

### Como a resposta assíncrona do gateway foi implementada
- **A compra responde sem esperar o gateway.** Ela grava o ingresso como `pending` e, na mesma transação, grava uma linha em `payment_attempts` com o resultado já sorteado pelo final do cartão e o momento em que ele deve ser aplicado (`due_at`), seguindo a tabela do brief. Depois responde `202` / redireciona.
- **Um worker aplica os resultados vencidos.** Ele roda no mesmo processo da app, a cada 250 ms ([src/domain/gatewayWorker.ts](src/domain/gatewayWorker.ts)), pega as tentativas vencidas com `FOR UPDATE SKIP LOCKED` e aplica `UPDATE tickets SET status = ... WHERE id = $1 AND status = 'pending'`.
- **O guard `AND status = 'pending'` cumpre R11.** Uma resposta que chega depois do cancelamento não altera ingressos `cancelled` ou `refunded`.
- **Sobrevive a restart.** Como as tentativas estão no banco, a app pode reiniciar com ingressos pendentes e eles não ficam pendentes para sempre.
- **Tempos curtos só nos testes.** O atraso é multiplicado por `GATEWAY_DELAY_SCALE`: o valor é `1` no modo padrão (o do avaliador) e `0.01` nos gates.

### Como a avaliação foi isolada do implementador
- **Sessões sem contexto compartilhado.** Cada feature foi implementada por uma sessão `claude -p` própria, rodando na sua branch ou worktree. Cada avaliação foi feita por **outra sessão nova**, sem o contexto da implementação, seguindo [docs/evaluator-prompt.md](docs/evaluator-prompt.md).
- **O avaliador avalia o comportamento, não a intenção.** Ele lê só o `AGENTS.md`, o PRD e o `contract.md`, sem spec nem plano. Executa cada item num clone limpo do commit avaliado, com projeto Docker e porta próprios.
- **Relatórios imutáveis.** Cada relatório é um arquivo novo em `evaluations/`, commitado sozinho e nunca editado. Para conferir: `git log --format="%h %ad" --date=iso -- <relatório>` mostra um único commit.
- **Papel do coordenador.** Uma terceira sessão, a coordenadora, só disparou as sessões, fez os merges (rodando os gates no código integrado antes de cada um) e atualizou o `project-state.json`.

### Outras decisões
- **Isolamento entre worktrees.** `CATRACA_PROJECT` e `CATRACA_PORT` permitem rodar várias worktrees ou avaliações ao mesmo tempo na mesma máquina. Sem essas variáveis, vale o padrão `catraca` / 3000.
- **Sessão por cookie assinado.** O logout limpa o cookie, mas não revoga no servidor uma cópia guardada antes. É uma limitação aceita para o MVP (ver [F01 spec](docs/features/F01-fundacao/spec.md)).
- **Fuso horário:** `America/Sao_Paulo`; `startsAt` sai na API com offset (`-03:00`).
