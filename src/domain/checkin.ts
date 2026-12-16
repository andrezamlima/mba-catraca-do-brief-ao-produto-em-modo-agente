// F06 — check-in (R10): a primeira situação verdadeira, na ordem do brief, define a mensagem.
import { withTx } from '../db.js';

/** Mensagens exatas de R10 (docs/BRIEF.md), na ordem de precedência. */
export const CHECKIN_MSG = {
  invalid: 'Ingresso inválido para este evento',
  eventCancelled: 'Evento cancelado',
  notConfirmed: 'Ingresso não confirmado',
  alreadyUsed: 'Ingresso já utilizado',
  ok: 'Entrada liberada',
} as const;

export type CheckinMessage = (typeof CHECKIN_MSG)[keyof typeof CHECKIN_MSG];

/**
 * Faz o check-in do código no evento e devolve a mensagem de R10.
 *
 * Concorrência: trava a linha do evento (`FOR UPDATE`, regra 4 do AGENTS.md; mesma ordem de
 * locks que compra/cancelamento: evento → ingresso, sem risco de deadlock) e depois o ingresso.
 * O status do evento é lido com o lock segurado, então um cancelamento concorrente ou já
 * aconteceu (→ `Evento cancelado`) ou espera o check-in terminar. O `WHERE checked_in = false`
 * no UPDATE garante uma única entrada mesmo com check-ins simultâneos do mesmo código.
 */
export async function checkIn(eventId: string, rawCode: unknown): Promise<CheckinMessage> {
  const code = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
  if (code.length !== 8) return CHECKIN_MSG.invalid;

  return withTx(async (client) => {
    const ev = await client.query<{ status: string }>('SELECT status FROM events WHERE id = $1 FOR UPDATE', [eventId]);
    const event = ev.rows[0];
    if (!event) return CHECKIN_MSG.invalid;

    const tk = await client.query<{ id: string; status: string; checked_in: boolean }>(
      'SELECT id, status, checked_in FROM tickets WHERE code = $1 AND event_id = $2 FOR UPDATE',
      [code, eventId],
    );
    const ticket = tk.rows[0];
    if (!ticket) return CHECKIN_MSG.invalid; // 1. inexistente ou de outro evento
    if (event.status === 'cancelled') return CHECKIN_MSG.eventCancelled; // 2.
    if (ticket.status !== 'confirmed') return CHECKIN_MSG.notConfirmed; // 3.
    if (ticket.checked_in) return CHECKIN_MSG.alreadyUsed; // 4.

    const upd = await client.query(
      `UPDATE tickets SET checked_in = true, checked_in_at = now(), updated_at = now()
        WHERE id = $1 AND checked_in = false`,
      [ticket.id],
    );
    return upd.rowCount === 1 ? CHECKIN_MSG.ok : CHECKIN_MSG.alreadyUsed; // 5.
  });
}
