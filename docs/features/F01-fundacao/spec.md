# F01 — Fundação & harness · Spec

**Wave:** W1 · **Consome:** — · **Provê:** schema, `db`, auth, guards, layout, seed, scripts, testes, `AGENTS.md`
**Critérios do PRD:** F01-AC01..AC09

## Stack
- Node 22 LTS + TypeScript (ESM), Fastify 5, `@fastify/view` + EJS, `@fastify/formbody`, `@fastify/cookie` (cookie assinado), `pg`, `bcryptjs`.
- Postgres 16 (imagem oficial), sem porta exposta no host.
- Vitest + `fastify.inject` para testes; ESLint + `tsc --noEmit`.
- `TZ=America/Sao_Paulo` no container da app.

## Estrutura
```
src/
  main.ts            # migra, roda seed, inicia worker (F03 registra), escuta :3000
  app.ts             # buildApp(): registra plugins, auth, rotas das features
  config.ts          # env: DATABASE_URL, COOKIE_SECRET, PARTNER_API_KEY, GATEWAY_DELAY_SCALE
  db.ts              # pool, query(), withTx(fn)
  migrate.ts         # aplica migrations/*.sql em ordem, tabela schema_migrations
  seed.ts            # idempotente
  ids.ts             # newId('evt'|'tkt'|'usr'), newTicketCode()
  auth/              # rotas /signup /login /logout + guards
  domain/            # módulos de domínio (F02+)
  routes/            # public.ts (F04), org.ts (F02/F06/F07), partner.ts (F05)
  views/             # layout.ejs, partials, páginas
migrations/001_init.sql
tests/
```
Cada feature registra suas rotas num arquivo próprio em `src/routes/` e uma linha em `app.ts`. Isso reduz os conflitos nas waves paralelas.

## Schema (`migrations/001_init.sql`), completo desde a W1
```sql
users(id text pk, name text not null, email text unique not null /* lower */, password_hash text not null,
      role text not null check (role in ('participant','organizer')), created_at timestamptz default now())
events(id text pk, organizer_id text not null references users, name text not null, starts_at timestamptz not null,
       venue text not null, capacity int not null check (capacity >= 1), price_cents int not null check (price_cents > 0),
       status text not null default 'draft' check (status in ('draft','published','cancelled')),
       created_at, updated_at, cancelled_at timestamptz null)
tickets(id text pk, event_id text not null references events, user_id text null references users,
        buyer_email text not null, code char(8) unique not null,
        status text not null check (status in ('pending','confirmed','declined','cancelled','refunded')),
        checked_in boolean not null default false, checked_in_at timestamptz null,
        price_cents int not null, channel text not null check (channel in ('web','partner')),
        created_at, updated_at)
  index (event_id, status)
payment_attempts(ticket_id text pk references tickets, outcome text check (outcome in ('approved','declined')),
                 due_at timestamptz not null, processed_at timestamptz null)
  index (due_at) where processed_at is null
```
IDs: `usr_`/`evt_`/`tkt_` + 10 caracteres base36 aleatórios. Código do ingresso: 8 caracteres do alfabeto `ABCDEFGHJKLMNPQRSTUVWXY23456789` (sem `Z`, `0`, `O`, `1`, `I`), então `ZZZZZZZZ` nunca existe.

## Contratos de código providos
- `db.query(sql, params)`, `db.withTx(async (client) => ...)`: BEGIN/COMMIT/ROLLBACK.
- `auth.currentUser(req)` → `{id, name, email, role} | null`.
- `requireOrganizer` (preHandler): visitante → 302 `/login?next=...`; participante → 403 "Acesso restrito".
- `requireParticipant` (preHandler): visitante → 302 `/login?next=...`; organizador → 403.
- `layout.ejs` com navegação: Vitrine, Meus ingressos (participante), Meus eventos (organizador), Entrar/Sair/Criar conta.

## Auth
- Cadastro: nome, e-mail (formato válido, único, salvo em minúsculas), senha (mín. 6). Cria `role='participant'` e já loga.
- Login: e-mail + senha; cookie assinado `sid` com o id do usuário (httpOnly, sameSite=lax). Logout: POST `/logout` limpa o cookie.
- Organizador redireciona para `/org/events` após o login; participante para `/`.

## Seed (`seed.ts`, roda a cada boot)
`INSERT ... ON CONFLICT (email) DO NOTHING`:
| Papel | Nome | E-mail | Senha |
|---|---|---|---|
| Organizador A | Organizador A | `orga@catraca.dev` | `catraca123` |
| Organizador B | Organizador B | `orgb@catraca.dev` | `catraca123` |
| Participante | Participante Seed | `participante@catraca.dev` | `catraca123` |
Chave de parceiro: `PARTNER_API_KEY`, default `catraca-partner-key` (docker-compose).

## Harness
- `docker-compose.yml`: nome de projeto `catraca`; `db` (postgres:16, `POSTGRES_USER/DB/PASSWORD=catraca`, healthcheck `pg_isready`, volume `catraca-db`), `app` (build `.`, `depends_on: db healthy`, porta `3000:3000`, healthcheck em `/health`).
- `scripts/up.sh`: `docker compose up -d --build --wait`, depois imprime a URL.
- `scripts/down.sh`: `docker compose down --remove-orphans`.
- `scripts/gates.sh`: `docker compose -p catraca-gates -f docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from test`, depois `down -v`. O container `test` roda `npm run lint && npm run typecheck && npm test` contra um Postgres próprio (sem tocar no banco da app e sem porta exposta).
- `scripts/test.sh [arquivos...]`: mesmo ambiente do gates, rodando só `vitest run <arquivos>` (para o avaliador exercitar itens específicos).
- `GET /health` → `200 {"ok":true}` depois que migrations e seed terminam.
- `.gitattributes`: `* text=auto eol=lf`; scripts `.sh` com bit executável.

## Decisões
- Cookie assinado, sem tabela de sessão: é suficiente para o MVP e não tem estado para limpar.
- Schema inteiro na W1, para que F02 e F03 (paralelas) não editem a mesma migration.
- Migrations SQL puras, sem ORM: o lock de linha de R07 fica explícito.
- Limitação aceita: como a sessão é só um cookie assinado com o id do usuário, o logout apaga o cookie no navegador, mas não invalida no servidor uma cópia do cookie guardada antes do logout. Isso foi apontado na avaliação 2026-12-16-1749 e aceito para o MVP, já que o brief não pede revogação de sessão.
