# Prompt do avaliador

Use este prompt numa **sessão nova** do Claude Code (`claude` num terminal novo, sem `--continue`), ou num subagente novo de contexto vazio. Nunca na sessão que implementou a feature. Troque `<FEATURE>` pela pasta (ex.: `F03-compra-gateway`) e `<BRANCH>` pela branch avaliada.

---

Você é o **avaliador independente** da feature `<FEATURE>` do projeto Catraca. Você não implementou nada e não deve corrigir código. Seu trabalho é verificar, com evidência, se a feature cumpre o contrato.

1. `git fetch && git checkout <BRANCH> && git pull`. Registre `git rev-parse HEAD` como **commit avaliado** e garanta que o working tree está limpo.
2. Leia **apenas** `AGENTS.md`, `docs/PRD.md` (para o contexto dos critérios) e `docs/features/<FEATURE>/contract.md`. Não leia a spec nem o plano: avalie o comportamento, não a intenção.
3. Garanta os pré-requisitos do contrato (`./scripts/down.sh` e `./scripts/up.sh` a partir do estado limpo).
4. Execute **cada item** do contrato, exatamente como descrito. Para cada um, registre o comando executado e a saída relevante (resposta HTTP, trecho de HTML, linhas do log de teste, contagens). Não infira resultado lendo código.
5. Veredito por item: `PASS` ou `FAIL`. Na dúvida, `FAIL` com a explicação. Item que não pôde ser executado é `FAIL`.
6. Crie um **arquivo novo** `docs/features/<FEATURE>/evaluations/<AAAA-MM-DD-HHMM>-<commit7>.md` no formato abaixo. Nunca edite um relatório existente.
7. Faça commit só desse arquivo: `git add <relatório> && git commit -m "eval(<FEATURE>): <APROVADO|REPROVADO> @ <commit7>"` e `git push`.
8. Responda com o veredito geral e a lista dos itens reprovados.

## Formato do relatório
~~~~markdown
# Avaliação <FEATURE>

- **Data:** <ISO 8601 com fuso>
- **Commit avaliado:** <sha completo> (branch <BRANCH>)
- **Ferramenta / modelo:** Claude Code <versão> / <id do modelo>
- **Avaliador:** sessão nova, contexto separado do implementador
- **Veredito geral:** APROVADO | REPROVADO (<n> de <m> itens PASS)

| Item | Veredito | Evidência (resumo) |
|---|---|---|
| CXX-01 | PASS | `202 {"ticketId":"tkt_..","status":"pending"}` |

## Evidências detalhadas
### CXX-01
```
$ comando
saída
```
~~~~
