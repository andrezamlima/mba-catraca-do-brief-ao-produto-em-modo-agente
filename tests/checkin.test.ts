import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/auth/users.js';
import { query } from '../src/db.js';
import { CHECKIN_MSG, checkIn } from '../src/domain/checkin.js';
import { newId, newTicketCode } from '../src/ids.js';
import { insertEvent } from './eventFixtures.js';
import { form, login, uniqueEmail } from './helpers.js';

type Status = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';

async function insertTicket(eventId: string, status: Status, opts: { checkedIn?: boolean; priceCents?: number } = {}) {
  const code = newTicketCode();
  await query(
    `INSERT INTO tickets (id, event_id, buyer_email, code, status, checked_in, checked_in_at, price_cents, channel)
     VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $6 THEN now() END, $7, 'partner')`,
    [newId('tkt'), eventId, uniqueEmail('buyer'), code, status, opts.checkedIn ?? false, opts.priceCents ?? 10000],
  );
  return code;
}

async function ticketByCode(code: string) {
  const { rows } = await query<{ checked_in: boolean; checked_in_at: Date | null; status: string }>(
    'SELECT checked_in, checked_in_at, status FROM tickets WHERE code = $1',
    [code],
  );
  return rows[0]!;
}

describe('checkIn (R10) — domínio', () => {
  it('mensagens exatas do brief', () => {
    expect(CHECKIN_MSG).toEqual({
      invalid: 'Ingresso inválido para este evento',
      eventCancelled: 'Evento cancelado',
      notConfirmed: 'Ingresso não confirmado',
      alreadyUsed: 'Ingresso já utilizado',
      ok: 'Entrada liberada',
    });
  });

  it('confirmado → Entrada liberada; de novo → Ingresso já utilizado; grava checked_in_at sem mudar o status', async () => {
    const ev = await insertEvent();
    const code = await insertTicket(ev, 'confirmed');
    expect(await checkIn(ev, code)).toBe(CHECKIN_MSG.ok);
    const t = await ticketByCode(code);
    expect(t.checked_in).toBe(true);
    expect(t.checked_in_at).toBeInstanceOf(Date);
    expect(t.status).toBe('confirmed');
    expect(await checkIn(ev, code)).toBe(CHECKIN_MSG.alreadyUsed);
  });

  it('código normalizado: espaços e minúsculas', async () => {
    const ev = await insertEvent();
    const code = await insertTicket(ev, 'confirmed');
    expect(await checkIn(ev, `  ${code.toLowerCase()} `)).toBe(CHECKIN_MSG.ok);
  });

  it.each<Status>(['pending', 'declined', 'cancelled', 'refunded'])('%s → Ingresso não confirmado', async (status) => {
    const ev = await insertEvent();
    const code = await insertTicket(ev, status);
    expect(await checkIn(ev, code)).toBe(CHECKIN_MSG.notConfirmed);
    expect((await ticketByCode(code)).checked_in).toBe(false);
  });

  it('código inexistente, vazio ou malformado → Ingresso inválido para este evento', async () => {
    const ev = await insertEvent();
    for (const c of ['ZZZZZZZZ', '', '   ', 'ABC', 'ABCDEFGHIJ', undefined, 42]) {
      expect(await checkIn(ev, c)).toBe(CHECKIN_MSG.invalid);
    }
  });

  it('código de outro evento (de outro organizador) → inválido, mesmo confirmado; não marca check-in', async () => {
    const e1 = await insertEvent();
    const e2 = await insertEvent();
    const code = await insertTicket(e2, 'confirmed');
    expect(await checkIn(e1, code)).toBe(CHECKIN_MSG.invalid);
    expect((await ticketByCode(code)).checked_in).toBe(false);
  });

  it('precedência: inválido vence Evento cancelado (código de outro evento em evento cancelado)', async () => {
    const e1 = await insertEvent({ status: 'cancelled' });
    const e2 = await insertEvent();
    const code = await insertTicket(e2, 'confirmed');
    expect(await checkIn(e1, code)).toBe(CHECKIN_MSG.invalid);
    expect(await checkIn(e1, 'ZZZZZZZZ')).toBe(CHECKIN_MSG.invalid);
  });

  it('evento cancelado (update direto) → Evento cancelado, vence não confirmado e já utilizado', async () => {
    const ev = await insertEvent();
    const confirmed = await insertTicket(ev, 'confirmed');
    const refunded = await insertTicket(ev, 'refunded');
    const used = await insertTicket(ev, 'confirmed', { checkedIn: true });
    await query(`UPDATE events SET status = 'cancelled' WHERE id = $1`, [ev]);
    expect(await checkIn(ev, confirmed)).toBe(CHECKIN_MSG.eventCancelled);
    expect(await checkIn(ev, refunded)).toBe(CHECKIN_MSG.eventCancelled);
    expect(await checkIn(ev, used)).toBe(CHECKIN_MSG.eventCancelled);
    expect((await ticketByCode(confirmed)).checked_in).toBe(false);
  });

  it('precedência: não confirmado vence já utilizado', async () => {
    const ev = await insertEvent();
    const code = await insertTicket(ev, 'refunded', { checkedIn: true });
    expect(await checkIn(ev, code)).toBe(CHECKIN_MSG.notConfirmed);
  });

  it('F06-AC05: 10 check-ins simultâneos do mesmo código → 1 Entrada liberada, 9 Ingresso já utilizado', async () => {
    const ev = await insertEvent();
    const code = await insertTicket(ev, 'confirmed');
    const results = await Promise.all(Array.from({ length: 10 }, () => checkIn(ev, code)));
    expect(results.filter((r) => r === CHECKIN_MSG.ok)).toHaveLength(1);
    expect(results.filter((r) => r === CHECKIN_MSG.alreadyUsed)).toHaveLength(9);
  });
});

describe('POST /org/events/:id/checkin — rota', () => {
  const PASSWORD = 'segredo1';
  let app: FastifyInstance;
  let orgA: { id: string; cookie: string };
  let orgB: { id: string; cookie: string };

  async function newOrganizer() {
    const id = newId('usr');
    const email = uniqueEmail('org');
    await query(`INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, 'Org', $2, $3, 'organizer')`, [
      id,
      email,
      await hashPassword(PASSWORD),
    ]);
    return { id, cookie: await login(app, email, PASSWORD) };
  }

  function postCheckin(eventId: string, cookie: string | null, code: string) {
    const f = form({ code });
    return app.inject({
      method: 'POST',
      url: `/org/events/${eventId}/checkin`,
      payload: f.payload,
      headers: { ...f.headers, ...(cookie ? { cookie } : {}) },
    });
  }

  const result = (html: string) => html.match(/id="checkin-result"[^>]*>([^<]*)</)?.[1];

  beforeAll(async () => {
    app = await buildApp();
    orgA = await newOrganizer();
    orgB = await newOrganizer();
  });
  afterAll(async () => {
    await app.close();
  });

  it('re-renderiza a página de gestão (200) com a mensagem em #checkin-result e o painel atualizado', async () => {
    const ev = await insertEvent({ organizerId: orgA.id });
    const code = await insertTicket(ev, 'confirmed');
    const res = await postCheckin(ev, orgA.cookie, code);
    expect(res.statusCode).toBe(200);
    expect(result(res.body)).toBe('Entrada liberada');
    expect(res.body).toContain('id="dash-checkins">1<');
    expect(res.body).toContain(`action="/org/events/${ev}/checkin"`);

    const again = await postCheckin(ev, orgA.cookie, code);
    expect(result(again.body)).toBe('Ingresso já utilizado');
    expect(result((await postCheckin(ev, orgA.cookie, 'ZZZZZZZZ')).body)).toBe('Ingresso inválido para este evento');
  });

  it('GET da gestão mostra o formulário de check-in, sem resultado', async () => {
    const ev = await insertEvent({ organizerId: orgA.id });
    const res = await app.inject({ url: `/org/events/${ev}`, headers: { cookie: orgA.cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('name="code"');
    expect(res.body).not.toContain('id="checkin-result"');
  });

  it('evento cancelado: o campo continua e a mensagem é Evento cancelado', async () => {
    const ev = await insertEvent({ organizerId: orgA.id });
    const code = await insertTicket(ev, 'confirmed');
    await query(`UPDATE events SET status = 'cancelled' WHERE id = $1`, [ev]);
    const res = await postCheckin(ev, orgA.cookie, code);
    expect(res.statusCode).toBe(200);
    expect(result(res.body)).toBe('Evento cancelado');
  });

  it('B não faz check-in no evento de A: 404 genérico, sem dados de E1, e o ingresso não é marcado', async () => {
    const ev = await insertEvent({ organizerId: orgA.id });
    const code = await insertTicket(ev, 'confirmed');
    const res = await postCheckin(ev, orgB.cookie, code);
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain('Evento F03');
    expect(res.body).not.toContain(code);
    expect(res.body).not.toContain('dash-');
    expect((await ticketByCode(code)).checked_in).toBe(false);
  });

  it('evento inexistente → 404; sem login → redireciona/recusa e não marca', async () => {
    expect((await postCheckin('evt_naoexiste', orgA.cookie, 'ZZZZZZZZ')).statusCode).toBe(404);
    const ev = await insertEvent({ organizerId: orgA.id });
    const code = await insertTicket(ev, 'confirmed');
    const anon = await postCheckin(ev, null, code);
    expect([302, 401, 403]).toContain(anon.statusCode);
    expect((await ticketByCode(code)).checked_in).toBe(false);
  });
});
