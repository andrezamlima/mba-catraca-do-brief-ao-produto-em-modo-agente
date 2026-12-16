# AGENTS.md — porta de entrada dos agentes

Catraca: venda de ingressos para eventos pequenos. Node 22 + TypeScript + Fastify + EJS + Postgres 16, tudo em Docker.

## Comandos
| O quê | Comando |
|---|---|
| Subir tudo (build, migrations, seed) | `./scripts/up.sh` → http://localhost:3000 |
| Derrubar tudo | `./scripts/down.sh` |
| Gates (lint + typecheck + testes) | `./scripts/gates.sh` |
| Rodar só alguns testes | `./scripts/test.sh tests/<arquivo>.test.ts` |
| Rajada de concorrência (passo 15) | `./scripts/burst.sh <eventId>` |
| Fluxo do avaliador (partes de API) | `./scripts/evaluator-flow.sh` |

Seed: `orga@catraca.dev`, `orgb@catraca.dev`, `participante@catraca.dev`, senha `catraca123`. Chave de parceiro: `catraca-partner-key`.

## Mapa dos artefatos
| Artefato | Caminho |
|---|---|
| Brief (regras R01–R13, fluxo do avaliador) | `docs/BRIEF.md` |
| PRD (features, grafo, waves, critérios) | `docs/PRD.md` |
| Spec / plano / contrato de cada feature | `docs/features/F0X-<nome>/{spec,plan,contract}.md` |
| Relatórios de avaliação | `docs/features/F0X-<nome>/evaluations/` |
| Prompt do avaliador | `docs/evaluator-prompt.md` |
| Estado do projeto | `project-state.json` |

## Regras do projeto
1. **Comece pelo estado.** Leia `project-state.json` e trabalhe só na feature da wave atual. Leia a spec, o plano e o contrato dela antes de codar.
2. **Contratos de código são fixos.** Assinaturas em `src/domain/*` descritas nas specs não mudam sem atualizar a spec de quem provê e avisar quem consome.
3. **Regras de negócio no domínio.** Vagas, compra, check-in, painel e cancelamento ficam em `src/domain/`; rotas só traduzem HTTP ↔ domínio.
4. **Concorrência:** toda operação que lê/altera lotação ou status do evento trava a linha do evento (`SELECT ... FOR UPDATE`) dentro de `withTx`. Transição do gateway só com `WHERE status='pending'`.
5. **Schema** só muda por nova migration em `migrations/NNN_*.sql`; nunca edite uma migration já mergeada.
6. **Mensagens e valores do brief são exatos** (`Ingressos esgotados`, mensagens de check-in, JSON da API). Copie do brief, não reescreva.
7. **Gates verdes antes de abrir PR.** Commits pequenos; uma branch `feat/F0X` por feature; PR para `main`.
8. **Quem implementa não avalia.** Ao terminar, peça a avaliação numa sessão nova (`docs/evaluator-prompt.md`). Não edite relatórios existentes: cada avaliação gera um arquivo novo.
9. **Atualize `project-state.json`** ao mudar o status de uma feature (`planned` → `in_progress` → `in_review` → `done`) e ao gerar um relatório.
10. Linha de fim LF; scripts `.sh` executáveis; nada de chave real de pagamento.

## Waves
W1: F01 · W2: F02 ‖ F03 · W3: F04 ‖ F05 ‖ F06 · W4: F07. Waves paralelas usam `git worktree add ../catraca-F0X -b feat/F0X`, uma sessão de agente por worktree, com um primeiro commit cedo em cada branch.
