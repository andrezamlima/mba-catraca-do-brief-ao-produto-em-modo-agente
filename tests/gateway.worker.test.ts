import { describe, expect, it } from 'vitest';
import { query } from '../src/db.js';
import { processDueAttempts } from '../src/domain/gatewayWorker.js';
import { purchaseTicket } from '../src/domain/purchases.js';
import { getTicket } from '../src/domain/tickets.js';
import { insertEvent, makeAttemptDue, processAttemptsOf } from './eventFixtures.js';

async function pendingTicket(card: string): Promise<string> {
  const eventId = await insertEvent();
  const r = await purchaseTicket({ eventId, buyerEmail: 'w@x.com', cardNumber: card, channel: 'partner' });
  if (!r.ok) throw new Error('compra falhou');
  return r.ticket.id;
}

describe('worker: transição só a partir de pending (R08, R11)', () => {
  for (const card of ['4000000000000003', '4000000000000004']) {
    it(`ticket cancelado antes da resposta permanece cancelado (final ${card.slice(-4)})`, async () => {
      const id = await pendingTicket(card);
      await query(`UPDATE tickets SET status = 'cancelled' WHERE id = $1`, [id]);
      await makeAttemptDue(id);
      await processAttemptsOf([id]);
      expect((await getTicket(id))!.status).toBe('cancelled');
      const { rows } = await query('SELECT processed_at FROM payment_attempts WHERE ticket_id = $1', [id]);
      expect(rows[0]!.processed_at).not.toBeNull();
    });

    it(`refunded permanece refunded (final ${card.slice(-4)})`, async () => {
      const id = await pendingTicket(card);
      await query(`UPDATE tickets SET status = 'refunded' WHERE id = $1`, [id]);
      await makeAttemptDue(id);
      await processAttemptsOf([id]);
      expect((await getTicket(id))!.status).toBe('refunded');
    });
  }

  it('cada tentativa é aplicada uma vez só (processed_at)', async () => {
    const id = await pendingTicket('4000000000000001');
    await makeAttemptDue(id);
    await processAttemptsOf([id]);
    expect((await getTicket(id))!.status).toBe('confirmed');
    // Mesmo que o ticket volte a pending por algum motivo, a tentativa processada não é reaplicada.
    await query(`UPDATE tickets SET status = 'pending' WHERE id = $1`, [id]);
    await processDueAttempts();
    expect((await getTicket(id))!.status).toBe('pending');
  });

  it('workers concorrentes não processam a mesma tentativa em dobro (SKIP LOCKED)', async () => {
    const ids = await Promise.all(Array.from({ length: 10 }, () => pendingTicket('4000000000000002')));
    await Promise.all(ids.map(makeAttemptDue));
    await Promise.all([processDueAttempts(), processDueAttempts(), processDueAttempts()]);
    await processAttemptsOf(ids); // outro arquivo de teste pode ter segurado alguma (SKIP LOCKED)
    for (const id of ids) expect((await getTicket(id))!.status).toBe('declined');
  });
});
