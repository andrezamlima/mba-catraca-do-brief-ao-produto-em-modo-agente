// F03 — compra de ingresso. Ordem igual ao contrato da API:
// validação → evento disponível → vaga → cria pendente + tentativa no gateway.
import { isValidEmail } from '../auth/index.js';
import { withTx, type TxClient } from '../db.js';
import { newId, newTicketCode } from '../ids.js';
import { simulateGateway } from './gateway.js';

export type PurchaseInput = {
  eventId: string;
  buyerEmail: unknown;
  cardNumber: unknown;
  userId?: string;
  channel: 'web' | 'partner';
};

export type PurchaseResult =
  | { ok: true; ticket: { id: string; code: string; status: 'pending'; eventId: string } }
  | { ok: false; error: 'invalid_request' | 'event_not_available' | 'sold_out' };

const CARD_RE = /^\d{16}$/;
const MAX_CODE_ATTEMPTS = 5;

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23505';
}

/**
 * Compra um ingresso. Responde sem esperar o gateway (R06): o ingresso nasce `pending`
 * e a resposta fica agendada em `payment_attempts`, aplicada pelo worker.
 *
 * R07: o `SELECT ... FOR UPDATE` na linha do evento serializa todas as compras (e mudanças
 * de lotação/status) do mesmo evento; contagem e insert acontecem com o lock segurado.
 */
export async function purchaseTicket(input: PurchaseInput): Promise<PurchaseResult> {
  const { eventId, buyerEmail, cardNumber, userId, channel } = input;

  // 1. Validação, sem tocar no banco.
  if (!isValidEmail(buyerEmail) || typeof cardNumber !== 'string' || !CARD_RE.test(cardNumber)) {
    return { ok: false, error: 'invalid_request' };
  }
  if (typeof eventId !== 'string' || eventId === '') return { ok: false, error: 'event_not_available' };

  return withTx(async (client) => {
    // 2. Trava o evento.
    const ev = await client.query<{ id: string; status: string; capacity: number; price_cents: number }>(
      'SELECT id, status, capacity, price_cents FROM events WHERE id = $1 FOR UPDATE',
      [eventId],
    );
    const event = ev.rows[0];
    if (!event || event.status !== 'published') return { ok: false, error: 'event_not_available' } as const;

    // 3. Vagas ocupadas (pendente + confirmado), com o lock segurado.
    const occ = await client.query<{ n: number }>(
      `SELECT count(*) AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
      [eventId],
    );
    if ((occ.rows[0]?.n ?? 0) >= event.capacity) return { ok: false, error: 'sold_out' } as const;

    // 4. Ingresso pendente com o preço atual do evento (R03).
    const ticket = await insertTicket(client, {
      eventId,
      userId: userId ?? null,
      buyerEmail,
      priceCents: event.price_cents,
      channel,
    });

    // 5. Agenda a resposta do gateway.
    const decision = simulateGateway(cardNumber);
    await client.query(
      `INSERT INTO payment_attempts (ticket_id, outcome, due_at)
       VALUES ($1, $2, clock_timestamp() + make_interval(secs => $3::double precision / 1000))`,
      [ticket.id, decision.outcome, decision.delayMs],
    );

    // 6. COMMIT (withTx) e retorna sem esperar o gateway.
    return { ok: true, ticket: { id: ticket.id, code: ticket.code, status: 'pending', eventId } } as const;
  });
}

async function insertTicket(
  client: TxClient,
  t: { eventId: string; userId: string | null; buyerEmail: string; priceCents: number; channel: 'web' | 'partner' },
): Promise<{ id: string; code: string }> {
  for (let attempt = 1; ; attempt++) {
    const id = newId('tkt');
    const code = newTicketCode();
    // Savepoint: uma colisão (23505) não aborta a transação nem solta o lock do evento.
    await client.query('SAVEPOINT ticket_insert');
    try {
      await client.query(
        `INSERT INTO tickets (id, event_id, user_id, buyer_email, code, status, price_cents, channel)
         VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7)`,
        [id, t.eventId, t.userId, t.buyerEmail, code, t.priceCents, t.channel],
      );
      await client.query('RELEASE SAVEPOINT ticket_insert');
      return { id, code };
    } catch (err) {
      await client.query('ROLLBACK TO SAVEPOINT ticket_insert');
      if (!isUniqueViolation(err) || attempt >= MAX_CODE_ATTEMPTS) throw err;
    }
  }
}
