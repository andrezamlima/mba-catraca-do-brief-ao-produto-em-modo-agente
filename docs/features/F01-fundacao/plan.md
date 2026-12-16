# F01 — Fundação & harness · Plano

1. `package.json` (scripts `build`, `start`, `dev`, `lint`, `typecheck`, `test`), `tsconfig.json`, ESLint, `.gitattributes`, `.gitignore`, `.dockerignore`.
2. `Dockerfile` multi-stage (node:22-alpine: `npm ci` → `tsc` → runtime com `node dist/main.js`; copia `migrations/` e `src/views/`).
3. `docker-compose.yml` (db + app com healthchecks) e `docker-compose.test.yml` (db-test + test).
4. `src/config.ts`, `src/db.ts` (`query`, `withTx`), `src/migrate.ts`, `migrations/001_init.sql`.
5. `src/ids.ts` (ids e código de ingresso) + teste do alfabeto.
6. `src/seed.ts` idempotente + teste (rodar duas vezes → 3 usuários).
7. `src/auth/`: rotas de cadastro/login/logout, `currentUser`, guards; views `login.ejs`, `signup.ejs`, `layout.ejs`, página `/` provisória.
8. `src/app.ts` + `src/main.ts` + `/health`.
9. Testes: cadastro, e-mail duplicado, login inválido, logout, guards (visitante → 302, participante → 403 numa rota `/org/ping` de teste).
10. `scripts/up.sh`, `down.sh`, `gates.sh`, `test.sh` (com `set -euo pipefail`), marcados como executáveis.
11. `AGENTS.md` e `CLAUDE.md` revisados com os comandos reais.
12. Checagem manual: `up` → login dos 3 usuários → `down` → `docker ps` vazio → `up` de novo.
13. Commit, PR `feat/F01`, avaliação independente, merge.
