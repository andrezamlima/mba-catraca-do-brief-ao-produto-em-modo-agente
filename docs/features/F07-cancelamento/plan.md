# F07 — Cancelamento · Plano

1. Branch `feat/F07` a partir da `main` com F01–F06 integradas.
2. `domain/cancel.ts` + rota + partial `cancel.ejs`; página de gestão em modo "cancelado".
3. Testes de integração (ver spec), inclusive a corrida compra × cancelamento.
4. `scripts/evaluator-flow.sh`, rodado contra a app real (modo padrão, leva ~3 min por causa dos cartões lentos).
5. `./scripts/gates.sh` verde.
6. PR `feat/F07`, avaliação independente, correções, merge.
7. Depois do merge: integração final (clone limpo, fluxo completo 1–17).
