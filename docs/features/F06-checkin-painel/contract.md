# F06 — Check-in & Painel · Contrato

## Pré-requisitos
- `./scripts/up.sh` no commit avaliado (modo padrão); A logado (`a.jar`), B logado (`b.jar`).
- A cria e publica E1 (lotação 2, R$ 100,00) pela área `/org`.
- Compras via CLI de F03 (F04/F05 são paralelas): `P="docker compose exec -T app node dist/cli/purchase.js"`.
- Check-in: `curl -b a.jar -d code=<C> $WEB/org/events/<E1>/checkin | grep -o 'id="checkin-result"[^<]*<[^>]*>[^<]*'` (ou pelo navegador).
- Painel: `curl -b a.jar $WEB/org/events/<E1>` e ler os `#dash-*`.

## Itens
| ID | Verificação | Esperado |
|---|---|---|
| C06-01 | `$P E1 a@x.com 4000000000000001` (C1), espera confirmar; `$P E1 b@x.com 4000000000000004` (C2, pendente); painel | Confirmados 1, Pendentes 1, Check-ins 0, Vagas 0, Receita R$ 100,00, Estornados 0 |
| C06-02 | Check-in C1 | `Entrada liberada` |
| C06-03 | Check-in C1 de novo | `Ingresso já utilizado` |
| C06-04 | Check-in C2 (pendente) | `Ingresso não confirmado` |
| C06-05 | Check-in `ZZZZZZZZ` | `Ingresso inválido para este evento` |
| C06-06 | B cria/publica E2; `$P E2 ...0001` (C3); A faz check-in de C3 em E1 | `Ingresso inválido para este evento` |
| C06-07 | Painel de E1 após C06-02 | Check-ins 1; Confirmados 1 (o check-in não muda o status) |
| C06-08 | Após 45 s (C2 recusado): painel e check-in de C2 | Pendentes 0, Vagas 1; C2 → `Ingresso não confirmado` |
| C06-09 | A muda o preço para R$ 150,00 e a lotação para 3; `$P E1 ...0001` ×2, esperar confirmar; painel | Confirmados 3, Pendentes 0, Vagas 0, Receita R$ 400,00 (100 + 150 + 150) |
| C06-10 | Via psql `update events set status='cancelled'` num evento de teste com ticket confirmado; check-in desse código | `Evento cancelado` |
| C06-11 | B: `GET /org/events/<E1>` e `POST /org/events/<E1>/checkin code=C1` | 404 sem nenhum número, nome ou código de E1 |
| C06-12 | `./scripts/test.sh tests/checkin.test.ts tests/dashboard.test.ts` | passa (inclui 10 check-ins simultâneos → 1 `Entrada liberada`) |

## Mapeamento critério → itens
| Critério | Itens |
|---|---|
| F06-AC01 | C06-02, C06-03, C06-04, C06-05, C06-10 |
| F06-AC02 | C06-05, C06-06 |
| F06-AC03 | C06-01, C06-07, C06-08 |
| F06-AC04 | C06-09 |
| F06-AC05 | C06-12 |
| X09 (F02→F06) | C06-02, C06-11 |
| X10 (F03→F06) | C06-01, C06-04, C06-08, C06-09 |
