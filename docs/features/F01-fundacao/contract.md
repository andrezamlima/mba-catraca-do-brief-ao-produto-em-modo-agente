# F01 — Fundação & harness · Contrato

## Pré-requisitos
- Linux/macOS/WSL com Docker, Git, Node LTS, `curl`.
- Nenhum container `catraca` rodando; porta 3000 livre.
- Clone limpo do commit avaliado numa pasta vazia: `git clone <repo> /tmp/eval && cd /tmp/eval && git checkout <commit>`.

## Itens

| ID | Verificação | Esperado |
|---|---|---|
| C01-01 | `./scripts/up.sh` no clone limpo, depois `curl -s localhost:3000/health` | exit 0; `{"ok":true}` |
| C01-02 | `curl -s -o /dev/null -w '%{http_code}' localhost:3000/login` | `200` |
| C01-03 | Login via formulário (`curl -c jar -d 'email=orga@catraca.dev&password=catraca123' localhost:3000/login`) para A, B e participante | 302 com cookie `sid`; organizador → `/org/events`, participante → `/` |
| C01-04 | Login com senha errada | página de login com mensagem de erro, sem cookie |
| C01-05 | `POST /signup` com nome/e-mail/senha novos; depois repetir com o mesmo e-mail | 1ª: 302 logado; 2ª: erro "E-mail já cadastrado" |
| C01-06 | `POST /logout` com o cookie; depois acessar página que exige login | cookie limpo; redireciona ao login |
| C01-07 | Visitante `GET /org/events` | 302 para `/login` |
| C01-08 | Participante logado `GET /org/events` | 403 |
| C01-09 | `./scripts/down.sh`; `curl localhost:3000/health`; `docker ps --filter name=catraca` | conexão recusada; nenhum container listado |
| C01-10 | `./scripts/up.sh` de novo; logs da app; login de A | sobe sem erro; seed não falha; login ok; `select count(*) from users where email like '%@catraca.dev'` = 3 |
| C01-11 | `./scripts/gates.sh; echo $?` | lint, typecheck e testes rodam; exit `0`; saída mostra testes executados |
| C01-12 | `grep -ri 'stripe\|api_key_live\|PAYMENT_KEY' .env* docker-compose.yml` e subir sem variáveis extras | nenhuma chave real exigida |
| C01-13 | Ler `AGENTS.md` e `CLAUDE.md` | AGENTS.md tem subir/derrubar/gates, regras e mapa de artefatos; CLAUDE.md referencia `AGENTS.md` |

## Mapeamento critério → itens
| Critério | Itens |
|---|---|
| F01-AC01 | C01-01, C01-02 |
| F01-AC02 | C01-09 |
| F01-AC03 | C01-10 |
| F01-AC04 | C01-03, C01-04 |
| F01-AC05 | C01-05, C01-06 |
| F01-AC06 | C01-11 |
| F01-AC07 | C01-07, C01-08 |
| F01-AC08 | C01-12 |
| F01-AC09 | C01-13 |
