import { describe, expect, it } from 'vitest';
import { query } from '../src/db.js';
import { processDueAttempts } from '../src/domain/gatewayWorker.js';
import { purchaseTicket } from '../src/domain/purchases.js';
import { getTicket, getTicketByCode, listTicketsForUser, seatStats } from '../src/domain/tickets.js';
import { TICKET_CODE_ALPHABET } from '../src/ids.js';
import { insertEvent, makeAttemptDue, processAttemptsOf } from './eventFixtures.js';
import { uniqueEmail } from './helpers.js';

const OK_CARD = '4000000000000001';
const buy = (eventId: string, cardNumber: unknown = OK_CARD, buyerEmail: unknown = uniqueEmail('buyer')) =>
  purchaseTicket({ eventId, buyerEmail, cardNumber, channel: 'web' });

async function ticketCount(eventId: string): Promise<number> {
  const { rows } = await query<{ n: number }>('SELECT count(*) AS n FROM tickets WHERE event_id = $1', [eventId]);
  return rows[0]!.n;
}

describe('purchaseTicket', () => {
  it('cria ingresso pending com código de 8 caracteres e agenda o gateway', async () => {
    const eventId = await insertEvent();
    const r = await buy(eventId);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.ticket.status).toBe('pending');
    expect(r.ticket.eventId).toBe(eventId);
    expect(r.ticket.code).toMatch(new RegExp(`^[${TICKET_CODE_ALPHABET}]{8}$`));
    const t = await getTicket(r.ticket.id);
    expect(t).toMatchObject({ status: 'pending', channel: 'web', userId: null, checkedIn: false });
    const { rows } = await query('SELECT outcome, processed_at FROM payment_attempts WHERE ticket_id = $1', [r.ticket.id]);
    expect(rows[0]).toMatchObject({ outcome: 'approved', processed_at: null });
    expect(await getTicketByCode(r.ticket.code.toLowerCase())).toMatchObject({ id: r.ticket.id });
  });

  it('valida antes de olhar o evento (invalid_request mesmo com evento inexistente)', async () => {
    const eventId = await insertEvent();
    const invalid: [unknown, unknown][] = [
      ['x', OK_CARD],
      [undefined, OK_CARD],
      [123, OK_CARD],
      ['a@x.com', '123'],
      ['a@x.com', '400000000000000'],
      ['a@x.com', '40000000000000011'],
      ['a@x.com', '400000000000000a'],
      ['a@x.com', 4000000000000001],
      ['a@x.com', undefined],
    ];
    for (const [buyerEmail, cardNumber] of invalid) {
      for (const id of [eventId, 'evt_inexistente']) {
        const r = await purchaseTicket({ eventId: id, buyerEmail, cardNumber, channel: 'partner' });
        expect(r).toEqual({ ok: false, error: 'invalid_request' });
      }
    }
    expect(await ticketCount(eventId)).toBe(0);
  });

  it('evento inexistente, rascunho ou cancelado → event_not_available', async () => {
    expect(await buy('evt_inexistente')).toEqual({ ok: false, error: 'event_not_available' });
    for (const status of ['draft', 'cancelled'] as const) {
      const eventId = await insertEvent({ status });
      expect(await buy(eventId)).toEqual({ ok: false, error: 'event_not_available' });
      expect(await ticketCount(eventId)).toBe(0);
    }
  });

  it('sem vaga → sold_out sem criar ingresso; pendente ocupa vaga', async () => {
    const eventId = await insertEvent({ capacity: 2 });
    expect((await buy(eventId, '4000000000000001')).ok).toBe(true);
    expect((await buy(eventId, '4000000000000004')).ok).toBe(true);
    expect(await seatStats(eventId)).toEqual({ capacity: 2, occupied: 2, available: 0 });
    expect(await buy(eventId)).toEqual({ ok: false, error: 'sold_out' });
    expect(await ticketCount(eventId)).toBe(2);
  });

  it('copia o preço do evento no momento da compra', async () => {
    const eventId = await insertEvent({ priceCents: 10000 });
    const a = await buy(eventId);
    await query('UPDATE events SET price_cents = 15000 WHERE id = $1', [eventId]);
    const b = await buy(eventId);
    if (!a.ok || !b.ok) throw new Error('compra falhou');
    expect((await getTicket(a.ticket.id))!.priceCents).toBe(10000);
    expect((await getTicket(b.ticket.id))!.priceCents).toBe(15000);
  });

  it('grava user_id e channel', async () => {
    const eventId = await insertEvent();
    const { rows } = await query<{ id: string }>(
      `INSERT INTO users (id, name, email, password_hash, role) VALUES ('usr_' || substr(md5(random()::text), 1, 10), 'P', $1, 'h', 'participant') RETURNING id`,
      [uniqueEmail('part')],
    );
    const userId = rows[0]!.id;
    const r = await purchaseTicket({ eventId, buyerEmail: 'p@x.com', cardNumber: OK_CARD, userId, channel: 'partner' });
    if (!r.ok) throw new Error('compra falhou');
    expect(await getTicket(r.ticket.id)).toMatchObject({ userId, channel: 'partner', buyerEmail: 'p@x.com' });
    const mine = await listTicketsForUser(userId);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ id: r.ticket.id, eventName: 'Evento F03' });
    expect(mine[0]!.eventStartsAt).toBeInstanceOf(Date);
  });
});

describe('seatStats', () => {
  it('available = 0 para evento cancelado; lança para evento inexistente', async () => {
    const eventId = await insertEvent({ capacity: 3 });
    await buy(eventId);
    await query(`UPDATE events SET status = 'cancelled' WHERE id = $1`, [eventId]);
    expect(await seatStats(eventId)).toEqual({ capacity: 3, occupied: 1, available: 0 });
    await expect(seatStats('evt_inexistente')).rejects.toThrow();
  });
});

describe('gateway + worker', () => {
  it('aprovado → confirmed; recusado → declined e a vaga volta', async () => {
    const eventId = await insertEvent({ capacity: 2 });
    const a = await buy(eventId, '4000000000000001');
    const d = await buy(eventId, '4000000000000002');
    if (!a.ok || !d.ok) throw new Error('compra falhou');
    expect((await seatStats(eventId)).available).toBe(0);
    await makeAttemptDue(a.ticket.id);
    await makeAttemptDue(d.ticket.id);
    await processAttemptsOf([a.ticket.id, d.ticket.id]);
    expect((await getTicket(a.ticket.id))!.status).toBe('confirmed');
    expect((await getTicket(d.ticket.id))!.status).toBe('declined');
    expect(await seatStats(eventId)).toEqual({ capacity: 2, occupied: 1, available: 1 });
    expect((await buy(eventId)).ok).toBe(true);
  });

  it('com GATEWAY_DELAY_SCALE dos testes, a resposta vence sozinha', async () => {
    const eventId = await insertEvent();
    const r = await buy(eventId, '4000000000000001');
    if (!r.ok) throw new Error('compra falhou');
    await processDueAttempts();
    await new Promise((res) => setTimeout(res, 100)); // 2–4 s × 0.01
    await processAttemptsOf([r.ticket.id]);
    expect((await getTicket(r.ticket.id))!.status).toBe('confirmed');
  });

  it('não processa tentativa que ainda não venceu', async () => {
    const eventId = await insertEvent();
    const r = await buy(eventId, '4000000000000001');
    if (!r.ok) throw new Error('compra falhou');
    await query(`UPDATE payment_attempts SET due_at = now() + interval '1 hour' WHERE ticket_id = $1`, [r.ticket.id]);
    await processDueAttempts();
    expect((await getTicket(r.ticket.id))!.status).toBe('pending');
  });
});
