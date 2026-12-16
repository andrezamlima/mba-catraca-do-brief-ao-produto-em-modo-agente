# F02 — Gestão de eventos · Plano

0. Commit inicial na branch `feat/F02` (esqueleto `src/domain/events.ts` + `src/routes/org.ts` registrados no `app.ts`). Faça isso cedo: é a prova de paralelismo da W2.
1. Utilitários: `parsePriceToCents`, `parseLocalDateTime` (America/Sao_Paulo), `formatStartsAtIso`, `formatBRL`, com testes unitários.
2. `domain/events.ts`: consultas e comandos, com `getOwnedEvent` como única porta de acesso da área `/org`.
3. Rotas e views: lista, novo, gestão, editar, publicar, 404 genérico.
4. Edição transacional com `FOR UPDATE` e checagem de ocupadas.
5. Partials vazios `checkin`, `dashboard`, `cancel`.
6. Testes de integração (ver spec) + `./scripts/gates.sh` verde.
7. Checagem manual no navegador com A e B.
8. PR `feat/F02`, avaliação independente, correções, merge (resolver conflito com F03 no `app.ts`, se houver).
