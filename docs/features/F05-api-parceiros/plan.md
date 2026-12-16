# F05 — API de parceiros · Plano

0. Commit inicial na branch `feat/F05` (plugin `src/routes/partner.ts` registrado, com o 401). Faça isso cedo: é a prova de paralelismo da W3.
1. Hook de autenticação + error handler 422.
2. As três rotas com serialização exata dos campos.
3. `scripts/burst.sh`.
4. Testes de integração + concorrência via HTTP; `./scripts/gates.sh` verde.
5. Checagem com tempos reais: fluxo do avaliador passos 2, 4, 6, 7, 8 e 16 via curl.
6. Rodar `scripts/burst.sh` em 5 eventos novos com a app real.
7. PR `feat/F05`, avaliação independente, correções, merge.
