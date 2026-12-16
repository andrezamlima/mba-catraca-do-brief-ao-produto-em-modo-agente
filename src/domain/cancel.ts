// F07 — cancelamento de evento (R11). Contrato em docs/features/F07-cancelamento/spec.md.
import { withTx } from '../db.js';
import { EventConflictError, EventNotFoundError } from './events.js';

export const MSG_CANCEL_ONLY_PUBLISHED = 'Só eventos publicados podem ser cancelados';
export const MSG_ALREADY_CANCELLED = 'Evento já está cancelado';

export type CancelResult = { refunded: number; cancelled: number };

const DEADLOCK = '40P01';
const MAX_ATTEMPTS = 3;

function isDeadlock(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === DEADLOCK;
}

async function cancelOnce(eventId: string, organizerId: string): Promise<CancelResult> {
  return withTx(async (client) => {
    // Mesmo lock da compra/edição/check-in (evento primeiro): uma compra concorrente espera
    // e depois vê `cancelled` → event_not_available; nenhum `pending` nasce depois daqui.
    const ev = await client.query<{ status: string }>(
      'SELECT status FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE',
      [eventId, organizerId],
    );
    const event = ev.rows[0];
    if (!event) throw new EventNotFoundError();
    if (event.status === 'cancelled') throw new EventConflictError(MSG_ALREADY_CANCELLED);
    if (event.status !== 'published') throw new EventConflictError(MSG_CANCEL_ONLY_PUBLISHED);

    await client.query(
      `UPDATE events SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = $1`,
      [eventId],
    );
    // Ingressos travados em ordem de id antes do UPDATE (ordem determinística de locks).
    await client.query(
      `SELECT id FROM tickets WHERE event_id = $1 AND status IN ('confirmed', 'pending') ORDER BY id FOR UPDATE`,
      [eventId],
    );
    // `checked_in` é preservado; o worker do gateway só mexe em `pending`, então uma
    // resposta tardia não altera `cancelled`/`refunded`.
    const { rows } = await client.query<{ status: string; n: number }>(
      `WITH upd AS (
         UPDATE tickets
            SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END,
                updated_at = now()
          WHERE event_id = $1 AND status IN ('confirmed', 'pending')
          RETURNING status)
       SELECT status, count(*) AS n FROM upd GROUP BY status`,
      [eventId],
    );
    const count = (s: string) => rows.find((r) => r.status === s)?.n ?? 0;
    return { refunded: count('refunded'), cancelled: count('cancelled') };
  });
}

/**
 * Cancela um evento publicado do organizador (R11), de forma síncrona: quando retorna,
 * confirmados já são `refunded` e pendentes `cancelled`.
 * Lança EventNotFoundError (inexistente/de outro organizador) ou EventConflictError (não publicado).
 */
export async function cancelEvent(eventId: string, organizerId: string): Promise<CancelResult> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await cancelOnce(eventId, organizerId);
    } catch (err) {
      // Deadlock raro com o worker do gateway (ele trava ingressos em lote): tenta de novo.
      if (!isDeadlock(err) || attempt >= MAX_ATTEMPTS) throw err;
    }
  }
}
