# F04 — Vitrine & Meus ingressos · Contrato

## Pré-requisitos
- `./scripts/up.sh` no commit avaliado (modo padrão).
- Navegador (ou `curl -c/-b` com cookie jars) em `$WEB=http://localhost:3000`.
- Organizador A cria eventos pela área `/org` (F02). A "outra compra" de X05 usa o CLI de F03: `docker compose exec -T app node dist/cli/purchase.js <eventId> <email> <card>`.

## Itens
| ID | Verificação | Esperado |
|---|---|---|
| C04-01 | A cria E (lotação 2, R$ 100,00, mês seguinte) sem publicar; deslogado, `GET /` e `GET /events/<E>` | E ausente da vitrine; detalhe 404 |
| C04-02 | A publica E; deslogado, `GET /` | E aparece com preço R$ 100,00 e 2 vagas |
| C04-03 | Criar conta nova em `/signup`; em `/events/<E>` comprar com `4000000000000001` | 302 → `/my-tickets`; linha com nome de E, status `pendente`, código de 8 caracteres |
| C04-04 | Recarregar `/my-tickets` até 5 s após a compra | status `confirmado` dentro de 5 s |
| C04-05 | CLI: compra de E com `4000000000000004` (pendente); como o participante, `GET /events/<E>` | página mostra `Ingressos esgotados` e não mostra `#purchase-form` |
| C04-06 | Participante faz `POST /events/<E>/purchase` com `4000000000000001` enquanto lotado | 409 com `Ingressos esgotados`; nenhum ticket novo em "Meus ingressos" |
| C04-07 | Participante da seed abre `/my-tickets` | não contém o código de C04-03 |
| C04-08 | Visitante `POST /events/<E>/purchase` e `GET /my-tickets` | 302 para `/login` |
| C04-09 | Participante compra com cartão `123` | 422 "Número do cartão deve ter 16 dígitos"; nenhum ticket criado |
| C04-10 | `./scripts/test.sh tests/storefront.test.ts` | passa (inclui a recusa liberando a vaga e o formulário voltando) |

## Mapeamento critério → itens
| Critério | Itens |
|---|---|
| F04-AC01 | C04-01, C04-02 |
| F04-AC02 | C04-03, C04-04 |
| F04-AC03 | C04-05, C04-06 |
| F04-AC04 | C04-08, C04-09 |
| F04-AC05 | C04-07 |
| X03 (F01→F04) | C04-03, C04-07 |
| X04 (F02→F04) | C04-01, C04-02 |
| X05 (F03→F04) | C04-03, C04-04, C04-05, C04-06, C04-10 |
