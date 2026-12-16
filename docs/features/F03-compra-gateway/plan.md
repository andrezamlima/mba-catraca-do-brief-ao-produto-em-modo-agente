# F03 — Núcleo de compra & gateway · Plano

0. Commit inicial na branch `feat/F03` (esqueletos de `domain/purchases.ts`, `domain/gateway.ts`, `domain/tickets.ts`). Faça isso cedo: é a prova de paralelismo da W2.
1. `gateway.ts` + testes unitários.
2. `purchases.ts` com validação → lock → contagem → insert → attempt.
3. `tickets.ts` (`getTicket`, `getTicketByCode`, `listTicketsForUser`, `seatStats`, rótulos).
4. `gatewayWorker.ts` + registro em `main.ts`.
5. CLIs de diagnóstico.
6. Testes de integração e de concorrência (10 rodadas × 30 compras). Rodar `./scripts/test.sh tests/purchases.concurrency.test.ts` 5 vezes seguidas.
7. Checagem com tempos reais: `up.sh`, inserir evento publicado via psql, comprar 0001/0004 pelo CLI e cronometrar.
8. PR `feat/F03`, avaliação independente, correções, merge (resolver conflito com F02 em `app.ts`/`main.ts`, se houver).
