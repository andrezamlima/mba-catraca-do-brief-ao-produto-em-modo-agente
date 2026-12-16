# F04 — Vitrine & Meus ingressos · Spec

**Wave:** W3 (paralela com F05 e F06) · **Consome:** F01 (auth, `requireParticipant`, layout), F02 (`listOnSaleEvents`, `getOnSaleEvent`), F03 (`purchaseTicket`, `seatStats`, `listTicketsForUser`, `STATUS_LABEL`)
**Critérios do PRD:** F04-AC01..AC05, X03, X04, X05

## Rotas (`src/routes/public.ts`)
| Método | Rota | Acesso | Efeito |
|---|---|---|---|
| GET | `/` | todos | vitrine: cards com nome, data, local, preço (R$) e vagas disponíveis de cada evento de `listOnSaleEvents()`; link para `/events/:id` |
| GET | `/events/:id` | todos | detalhe; 404 se `getOnSaleEvent` for nulo. Se `available = 0`: exibe **`Ingressos esgotados`** no lugar do formulário. Senão: participante vê o formulário (número do cartão); visitante vê "Entre para comprar"; organizador vê só os dados |
| POST | `/events/:id/purchase` | `requireParticipant` | `purchaseTicket({eventId, buyerEmail: user.email, cardNumber, userId, channel:'web'})` |
| GET | `/my-tickets` | `requireParticipant` | tabela: evento, data, status (rótulo pt-BR), código; mais recentes primeiro |

## Resultado da compra
| `PurchaseResult` | Resposta |
|---|---|
| ok | 302 → `/my-tickets?nova=<code>` (banner "Compra registrada: pendente") |
| `invalid_request` | 422, re-renderiza o detalhe com "Número do cartão deve ter 16 dígitos" |
| `event_not_available` | 404 "Evento indisponível" |
| `sold_out` | 409, re-renderiza o detalhe com **`Ingressos esgotados`** |

Elementos estáveis para verificação: `#sold-out` (mensagem de esgotado), `#purchase-form`, linhas de "Meus ingressos" com `data-ticket-code`, `data-status` (valor da API) e o rótulo visível.

## Notas
- O cartão não é armazenado (só o resultado e o prazo em `payment_attempts`).
- A página não se atualiza sozinha: recarregar mostra o status novo (fora de escopo, tempo real).
- Datas e preços formatados com os utilitários de F02 (`formatBRL`, data pt-BR).

## Testes
Integração com `app.inject` e `GATEWAY_DELAY_SCALE=0.01`: vitrine sem rascunho; compra → my-tickets pendente → worker → confirmado; esgotado (formulário some, POST → 409 com a mensagem); isolamento de "Meus ingressos" entre dois participantes; visitante → login; cartão inválido.
