# AGENTS.md — porta de entrada dos agentes

Catraca: venda de ingressos para eventos pequenos. Node 22 + TypeScript + Fastify + EJS + Postgres 16, tudo em Docker.

## Comandos
| O quê | Comando |
|---|---|
| Subir tudo (build, migrations, seed) | `./scripts/up.sh` → http://localhost:3000 (health: `/health`) |
| Derrubar tudo (mantém o volume do banco) | `./scripts/down.sh` |
| Gates (lint + typecheck + testes, em container com Postgres próprio) | `./scripts/gates.sh` |
| Rodar só alguns testes (mesmo ambiente do gates) | `./scripts/test.sh tests/<arquivo>.test.ts` |
| Logs da app | `docker compose logs -f app` |
| Rajada de concorrência (passo 15) — entregue pela F05 | `./scripts/burst.sh <eventId>` |
| Fluxo do avaliador (partes de API) — entregue pela F07 | `./scripts/evaluator-flow.sh` |

No host só é preciso Docker: build, lint, typecheck e testes rodam em containers. Para o editor, `npm ci` instala as dependências localmente.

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

## Convenções de código (F01)
- `src/db.ts`: `query(sql, params)` e `withTx(async (client) => ...)`; pool `pg` com 20 conexões.
- `src/ids.ts`: `newId('usr'|'evt'|'tkt')`, `newTicketCode()` (8 caracteres, alfabeto sem `Z`, `0`, `O`, `1`, `I`).
- `src/auth/index.ts`: `currentUser(req)`, guards `requireOrganizer` / `requireParticipant` (preHandler), `isValidEmail`.
- Rotas: cada feature no próprio arquivo de `src/routes/` (`public.ts` F04, `org.ts` F02/F06/F07, `partner.ts` F05) e uma linha em `src/app.ts`. Toda rota de `org.ts` passa por `requireOrganizer`.
- Views EJS em `src/views/`, renderizadas dentro de `layout.ejs` via `reply.view('<pagina>.ejs', { title, ... })`; `currentUser` já está disponível em toda view.
- Testes: `tests/*.test.ts` (Vitest + `app.inject`); o banco de testes é zerado e migrado no `tests/globalSetup.ts`. Use e-mails únicos (`uniqueEmail()` em `tests/helpers.ts`), pois os arquivos rodam em paralelo.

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

**Isolamento entre worktrees:** cada worktree exporta `CATRACA_PROJECT` e `CATRACA_PORT` próprios antes de qualquer script (ex.: `export CATRACA_PROJECT=catraca-f02 CATRACA_PORT=3002`). Assim `up/down/gates/test` de uma worktree não derrubam os containers de outra. Para comandos `docker compose` diretos (ex.: `exec`), passe `-p $CATRACA_PROJECT`. Sem as variáveis, vale o padrão `catraca` / 3000, que é o que o avaliador usa.
