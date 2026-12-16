# F04 — Vitrine & Meus ingressos · Plano

0. Commit inicial na branch `feat/F04` (`src/routes/public.ts` registrado, substituindo a `/` provisória de F01). Faça isso cedo: é a prova de paralelismo da W3.
1. Views `index.ejs` (vitrine), `event.ejs` (detalhe/compra/esgotado), `my-tickets.ejs`.
2. Rotas e mapeamento `PurchaseResult` → resposta.
3. Testes de integração (ver spec); `./scripts/gates.sh` verde.
4. Checagem manual: criar conta nova, comprar com 0001, recarregar "Meus ingressos" até confirmado (≤ 5 s); lotar e ver `Ingressos esgotados`.
5. PR `feat/F04`, avaliação independente, correções, merge.
