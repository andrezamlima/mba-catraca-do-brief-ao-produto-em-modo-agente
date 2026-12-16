# F07 — Cancelamento · Spec

**Wave:** W4 · **Consome:** F02 (gestão, `getOwnedEvent`, edição/publicação), F03 (tickets, worker com guard), F05 (API para verificação), F06 (check-in e painel)
**Critérios do PRD:** F07-AC01..AC04, X11, X12, X13, X14, X15

## Rota
`POST /org/events/:id/cancel` (`requireOrganizer` + `getOwnedEvent`, senão 404). Partial `cancel.ejs`: botão "Cancelar evento" com `onclick="return confirm(...)"` (o curl ignora), visível só quando `status='published'`.

## `domain/cancel.ts` → `cancelEvent(eventId, organizerId)`
Em `withTx`:
```sql
SELECT ... FROM events WHERE id=$1 AND organizer_id=$2 FOR UPDATE;   -- mesmo lock da compra
-- status != 'published' → erro 409 ('Só eventos publicados podem ser cancelados' / já cancelado)
UPDATE events SET status='cancelled', cancelled_at=now(), updated_at=now() WHERE id=$1;
UPDATE tickets SET status = CASE status WHEN 'confirmed' THEN 'refunded' WHEN 'pending' THEN 'cancelled' END,
       updated_at=now()
 WHERE event_id=$1 AND status IN ('confirmed','pending');
```
- Síncrono: quando a resposta HTTP volta, todos os tickets já mudaram (muito abaixo dos 10 s de R11).
- O lock garante que nenhuma compra concorrente crie um ticket `pending` depois do cancelamento: ela espera o lock e então vê `status='cancelled'` → `event_not_available`.
- Resposta tardia do gateway: o worker de F03 só atualiza `WHERE status='pending'`, então tickets `cancelled` ficam como estão (R11). `payment_attempts` continuam sendo processados (marcados `processed_at`) sem efeito.
- `checked_in` de um confirmado que vira `refunded` é preservado; ele sai de Check-ins porque Check-ins conta só `confirmed`.

## Irreversibilidade (R11)
- `updateEvent` e `publishEvent` (F02) rejeitam `status='cancelled'` com 409; F07 acrescenta testes e garante que a página de gestão de evento cancelado não mostra os formulários de editar/publicar/cancelar, só o selo "Evento cancelado".
- Não existe rota de "reativar".
- Saída da vitrine e da API: automática, porque `listOnSaleEvents`/`getOnSaleEvent` filtram `published`.

## Script do fluxo do avaliador
F07 entrega `scripts/evaluator-flow.sh`, que automatiza os passos de API do fluxo (2, 4, 6–8, 12–16), fazendo login de organizador por cookie para criar, publicar, editar e cancelar eventos e conferindo o painel por `grep` nos `#dash-*`. Ele imprime PASS/FAIL por passo e serve para a integração final; não substitui o fluxo manual da UI.

## Testes
Integração com `GATEWAY_DELAY_SCALE=0.01`: cancelamento converte confirmados/pendentes; resposta tardia não reverte; compra após cancelar → `event_not_available`; edição/publicação → 409; painel pós-cancelamento; check-in → `Evento cancelado`; B não cancela evento de A; compra concorrente × cancelamento (20 compras em paralelo com o cancelamento → nenhum ticket `pending`/`confirmed` sobra).
