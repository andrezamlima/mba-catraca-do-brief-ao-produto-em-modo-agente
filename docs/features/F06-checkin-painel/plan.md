# F06 — Check-in & Painel · Plano

0. Commit inicial na branch `feat/F06` (`domain/checkin.ts` com `CHECKIN_MSG`, rota registrada). Faça isso cedo: é a prova de paralelismo da W3.
1. `checkIn` transacional + testes de cada mensagem e de concorrência.
2. `eventDashboard` + testes com mix de status/preços.
3. Partials `checkin.ejs` e `dashboard.ejs` na página de gestão.
4. `./scripts/gates.sh` verde.
5. Checagem manual: passos 9–10 do fluxo do avaliador, com tickets criados pelo CLI de F03.
6. PR `feat/F06`, avaliação independente, correções, merge (conflito esperado com F04/F05 só em `app.ts`).
