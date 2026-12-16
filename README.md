# Catraca — do brief ao produto em modo agente

MVP de venda de ingressos para eventos pequenos, construído por agentes com SDD (PRD → spec/plano/contrato por feature → implementação → avaliação independente).

> 🚧 Em construção. As seções marcadas com *(a preencher)* são completadas ao final das waves.

## Como rodar
Pré-requisitos: Linux ou macOS (ou WSL), Docker, Git, Node.js LTS.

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
| Relatórios de avaliação | `docs/features/<feature>/evaluations/` |
| Prompt do avaliador | [docs/evaluator-prompt.md](docs/evaluator-prompt.md) |
| Estado do projeto | [project-state.json](project-state.json) |
| Porta de entrada dos agentes | [AGENTS.md](AGENTS.md) |

**PRs das waves paralelas:** *(a preencher)*
- W2: F02 — #?, F03 — #?
- W3: F04 — #?, F05 — #?, F06 — #?

## Decisões
*(a preencher ao final, a partir das specs)*
- **Stack:** Node 22 + TypeScript + Fastify + EJS + Postgres 16 em Docker. Uma app só para a web e a API.
- **R07 sob concorrência:** lock de linha do evento (`SELECT ... FOR UPDATE`) na transação de compra. Ver [F03 spec](docs/features/F03-compra-gateway/spec.md).
- **Gateway assíncrono:** tentativas persistidas em `payment_attempts` com `due_at`; worker em polling aplica o resultado só se o ingresso ainda estiver `pending`.
- **Avaliação isolada:** sessão nova do Claude Code por avaliação, lendo só o contrato. Ver [docs/evaluator-prompt.md](docs/evaluator-prompt.md).
