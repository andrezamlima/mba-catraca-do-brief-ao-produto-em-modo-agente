// F07 — cancelamento (R11) e integrações X11–X15. Ver docs/features/F07-cancelamento/spec.md.
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/auth/users.js';
import { query } from '../src/db.js';
import { cancelEvent, MSG_ALREADY_CANCELLED, MSG_CANCEL_ONLY_PUBLISHED } from '../src/domain/cancel.js';
import { CHECKIN_MSG, checkIn } from '../src/domain/checkin.js';
import { eventDashboard } from '../src/domain/dashboard.js';
import { EventConflictError, EventNotFoundError, publishEvent, updateEvent } from '../src/domain/events.js';
import { processDueAttempts } from '../src/domain/gatewayWorker.js';
import { purchaseTicket } from '../src/domain/purchases.js';
import { getTicket, seatStats } from '../src/domain/tickets.js';
import { newId } from '../src/ids.js';
import { insertEvent, insertOrganizer, makeAttemptDue, processAttemptsOf } from './eventFixtures.js';
import { form, login, signup, uniqueEmail } from './helpers.js';

const KEY = 'catraca-partner-key';
const APPROVE_FAST = '4000000000000001';
const APPROVE_SLOW = '4000000000000003';
const DECLINE_SLOW = '4000000000000004';

async function buy(eventId: string, card: string) {
  const r = await purchaseTicket({ eventId, buyerEmail: uniqueEmail('buyer'), cardNumber: card, channel: 'partner' });
  if (!r.ok) throw new Error(`compra falhou: ${r.error}`);
  return r.ticket;
}

async function confirm(ticketId: string) {
  await makeAttemptDue(ticketId);
  await processAttemptsOf([ticketId]);
  expect((await getTicket(ticketId))!.status).toBe('confirmed');
}

async function eventStatus(id: string) {
  const { rows } = await query<{ status: string; cancelled_at: Date | null }>(
    'SELECT status, cancelled_at FROM events WHERE id = $1',
    [id],
  );
  return rows[0]!;
}

describe('cancelEvent — domínio (R11)', () => {
  it('confirmados → refunded, pendentes → cancelled; recusados intocados; evento cancelled com cancelled_at', async () => {
    const org = await insertOrganizer();
    const ev = await insertEvent({ organizerId: org, capacity: 5 });
    const pending = await buy(ev, APPROVE_SLOW);
    const confirmed = await buy(ev, APPROVE_FAST);
    await confirm(confirmed.id);
    const declined = await buy(ev, '4000000000000002');
    await makeAttemptDue(declined.id);
    await processAttemptsOf([declined.id]);
    expect((await getTicket(declined.id))!.status).toBe('declined');

    expect(await cancelEvent(ev, org)).toEqual({ refunded: 1, cancelled: 1 });

    expect((await getTicket(confirmed.id))!.status).toBe('refunded');
    expect((await getTicket(pending.id))!.status).toBe('cancelled');
    expect((await getTicket(declined.id))!.status).toBe('declined');
    const e = await eventStatus(ev);
    expect(e.status).toBe('cancelled');
    expect(e.cancelled_at).toBeInstanceOf(Date);
  });

  it('X12: resposta tardia do gateway (aprova ou recusa) não reverte cancelled', async () => {
    const org = await insertOrganizer();
    const ev = await insertEvent({ organizerId: org });
    const approve = await buy(ev, APPROVE_SLOW);
    const decline = await buy(ev, DECLINE_SLOW);
    await cancelEvent(ev, org);
    await makeAttemptDue(approve.id);
    await makeAttemptDue(decline.id);
    await processAttemptsOf([approve.id, decline.id]);
    expect((await getTicket(approve.id))!.status).toBe('cancelled');
    expect((await getTicket(decline.id))!.status).toBe('cancelled');
    const { rows } = await query<{ processed_at: Date | null }>(
      'SELECT processed_at FROM payment_attempts WHERE ticket_id = ANY($1)',
      [[approve.id, decline.id]],
    );
    expect(rows.every((r) => r.processed_at !== null)).toBe(true);
  });

  it('check-in feito antes é preservado no refunded, mas sai dos Check-ins; painel (F07-AC04, X14)', async () => {
    const org = await insertOrganizer();
    const ev = await insertEvent({ organizerId: org, capacity: 5, priceCents: 5000 });
    const t1 = await buy(ev, APPROVE_FAST);
    const t2 = await buy(ev, APPROVE_FAST);
    await confirm(t1.id);
    await confirm(t2.id);
    await buy(ev, APPROVE_SLOW);
    expect(await checkIn(ev, t1.code)).toBe(CHECKIN_MSG.ok);

    await cancelEvent(ev, org);
    const t = await getTicket(t1.id);
    expect(t!.status).toBe('refunded');
    expect(t!.checkedIn).toBe(true);
    expect(await eventDashboard(ev)).toEqual({
      confirmed: 0,
      pending: 0,
      checkins: 0,
      available: 0,
      revenueCents: 0,
      refunded: 2,
    });
    expect(await checkIn(ev, t2.code)).toBe(CHECKIN_MSG.eventCancelled);
  });

  it('compra depois do cancelamento → event_not_available; vagas 0', async () => {
    const org = await insertOrganizer();
    const ev = await insertEvent({ organizerId: org });
    await cancelEvent(ev, org);
    const r = await purchaseTicket({ eventId: ev, buyerEmail: 'x@x.com', cardNumber: APPROVE_FAST, channel: 'partner' });
    expect(r).toEqual({ ok: false, error: 'event_not_available' });
    expect((await seatStats(ev)).available).toBe(0);
  });

  it('rascunho → 409 (só publicado); já cancelado → 409; de outro organizador/inexistente → NotFound', async () => {
    const org = await insertOrganizer();
    const draft = await insertEvent({ organizerId: org, status: 'draft' });
    await expect(cancelEvent(draft, org)).rejects.toThrow(new EventConflictError(MSG_CANCEL_ONLY_PUBLISHED));
    expect((await eventStatus(draft)).status).toBe('draft');

    const ev = await insertEvent({ organizerId: org });
    await cancelEvent(ev, org);
    await expect(cancelEvent(ev, org)).rejects.toThrow(new EventConflictError(MSG_ALREADY_CANCELLED));

    const other = await insertEvent();
    await expect(cancelEvent(other, org)).rejects.toBeInstanceOf(EventNotFoundError);
    expect((await eventStatus(other)).status).toBe('published');
    await expect(cancelEvent('evt_naoexiste', org)).rejects.toBeInstanceOf(EventNotFoundError);
  });

  it('F07-AC03: updateEvent e publishEvent recusam evento cancelado (409) sem alterar nada', async () => {
    const org = await insertOrganizer();
    const ev = await insertEvent({ organizerId: org, capacity: 5, priceCents: 10000 });
    await cancelEvent(ev, org);
    const input = { name: 'Novo', startsAt: '2099-01-01T20:00', venue: 'X', capacity: '10', price: '1,00' };
    await expect(updateEvent(ev, org, input)).rejects.toBeInstanceOf(EventConflictError);
    await expect(publishEvent(ev, org)).rejects.toBeInstanceOf(EventConflictError);
    const { rows } = await query('SELECT name, capacity, price_cents, status FROM events WHERE id = $1', [ev]);
    expect(rows[0]).toEqual({ name: 'Evento F03', capacity: 5, price_cents: 10000, status: 'cancelled' });
  });

  it('corrida compra × cancelamento: 20 compras em paralelo com o cancelamento → nenhum pending/confirmed sobra', async () => {
    for (let round = 0; round < 5; round++) {
      const org = await insertOrganizer();
      const ev = await insertEvent({ organizerId: org, capacity: 50 });
      const purchases = Array.from({ length: 20 }, (_, i) =>
        purchaseTicket({ eventId: ev, buyerEmail: `r${round}-${i}@x.com`, cardNumber: APPROVE_FAST, channel: 'partner' }),
      );
      const cancel = cancelEvent(ev, org);
      const results = await Promise.all(purchases);
      await cancel;
      // Cada compra ou entrou antes (e foi cancelada) ou viu o evento cancelado.
      for (const r of results) if (!r.ok) expect(r.error).toBe('event_not_available');

      const { rows } = await query<{ status: string; n: number }>(
        'SELECT status, count(*) AS n FROM tickets WHERE event_id = $1 GROUP BY status',
        [ev],
      );
      expect(rows.filter((r) => r.status === 'pending' || r.status === 'confirmed')).toEqual([]);
      const created = results.filter((r) => r.ok).length;
      expect(rows.reduce((s, r) => s + r.n, 0)).toBe(created);

      // E a resposta do gateway, que chega depois, não reverte nada.
      await query(
        `UPDATE payment_attempts SET due_at = now() - interval '1 second'
          WHERE ticket_id IN (SELECT id FROM tickets WHERE event_id = $1)`,
        [ev],
      );
      const ids = await query<{ id: string }>('SELECT id FROM tickets WHERE event_id = $1', [ev]);
      await processAttemptsOf(ids.rows.map((r) => r.id));
      const after = await query<{ n: number }>(
        `SELECT count(*) AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
        [ev],
      );
      expect(after.rows[0]!.n).toBe(0);
    }
  }, 60_000);

  it('cancelamento × worker do gateway em paralelo: estado final consistente', async () => {
    const org = await insertOrganizer();
    const ev = await insertEvent({ organizerId: org, capacity: 30 });
    const tickets = await Promise.all(Array.from({ length: 20 }, () => buy(ev, APPROVE_FAST)));
    await query(
      `UPDATE payment_attempts SET due_at = now() - interval '1 second' WHERE ticket_id = ANY($1)`,
      [tickets.map((t) => t.id)],
    );
    await Promise.all([processDueAttempts(), cancelEvent(ev, org), processDueAttempts()]);
    await processAttemptsOf(tickets.map((t) => t.id));
    const { rows } = await query<{ status: string }>('SELECT status FROM tickets WHERE event_id = $1', [ev]);
    expect(rows).toHaveLength(20);
    for (const r of rows) expect(['refunded', 'cancelled']).toContain(r.status);
  });
});

describe('POST /org/events/:id/cancel — rota e integração (X11, X13, X14, X15)', () => {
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

  function post(url: string, cookie: string | null, data: Record<string, string> = {}) {
    const f = form(data);
    return app.inject({ method: 'POST', url, payload: f.payload, headers: { ...f.headers, ...(cookie ? { cookie } : {}) } });
  }

  function partner(method: 'GET' | 'POST', url: string, body?: unknown) {
    return app.inject({
      method,
      url,
      headers: { 'x-api-key': KEY, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { payload: JSON.stringify(body) } : {}),
    });
  }

  async function partnerBuy(eventId: string, card: string) {
    const res = await partner('POST', `/api/partner/events/${eventId}/purchases`, {
      buyerEmail: uniqueEmail('api'),
      cardNumber: card,
    });
    expect(res.statusCode).toBe(202);
    return res.json() as { ticketId: string; code: string; status: string };
  }

  const dash = (html: string, k: string) => html.match(new RegExp(`id="dash-${k}">([^<]*)<`))?.[1];

  beforeAll(async () => {
    app = await buildApp();
    orgA = await newOrganizer();
    orgB = await newOrganizer();
  });
  afterAll(async () => {
    await app.close();
  });

  it('fluxo C07-01..10: cancela, tickets mudam, sai da vitrine/API, gestão sem formulários, 409s, painel, check-in', async () => {
    const ev = await insertEvent({ organizerId: orgA.id, capacity: 5, priceCents: 5000 });
    const before = await app.inject({ url: `/org/events/${ev}`, headers: { cookie: orgA.cookie } });
    expect(before.body).toContain(`action="/org/events/${ev}/cancel"`);
    expect(before.body).toContain('Cancelar evento');

    const t5 = await partnerBuy(ev, APPROVE_SLOW);
    const t6 = await partnerBuy(ev, APPROVE_FAST);
    await confirm(t6.ticketId);

    const res = await post(`/org/events/${ev}/cancel`, orgA.cookie);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`/org/events/${ev}`);

    // C07-03
    expect((await partner('GET', `/api/partner/tickets/${t6.ticketId}`)).json()).toMatchObject({ status: 'refunded' });
    expect((await partner('GET', `/api/partner/tickets/${t5.ticketId}`)).json()).toMatchObject({ status: 'cancelled' });

    // C07-04
    const list = (await partner('GET', '/api/partner/events')).json() as { id: string }[];
    expect(list.map((e) => e.id)).not.toContain(ev);
    expect((await app.inject({ url: '/' })).body).not.toContain(ev);
    expect((await app.inject({ url: `/events/${ev}` })).statusCode).toBe(404);

    // C07-05
    const buy = await partner('POST', `/api/partner/events/${ev}/purchases`, {
      buyerEmail: 'x@example.com',
      cardNumber: APPROVE_FAST,
    });
    expect(buy.statusCode).toBe(404);
    expect(buy.json()).toEqual({ error: 'event_not_available' });

    // C07-06: página sem formulários de editar/publicar/cancelar; POSTs → 409, evento inalterado
    const page = await app.inject({ url: `/org/events/${ev}`, headers: { cookie: orgA.cookie } });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Evento cancelado');
    expect(page.body).not.toContain(`action="/org/events/${ev}"`);
    expect(page.body).not.toContain(`action="/org/events/${ev}/publish"`);
    expect(page.body).not.toContain(`action="/org/events/${ev}/cancel"`);
    const edit = await post(`/org/events/${ev}`, orgA.cookie, {
      name: 'Hackeado',
      startsAt: '2099-01-01T20:00',
      venue: 'X',
      capacity: '100',
      price: '1,00',
    });
    expect(edit.statusCode).toBe(409);
    expect((await post(`/org/events/${ev}/publish`, orgA.cookie)).statusCode).toBe(409);
    // C07-07
    expect((await post(`/org/events/${ev}/cancel`, orgA.cookie)).statusCode).toBe(409);
    const { rows } = await query('SELECT name, capacity, price_cents, status FROM events WHERE id = $1', [ev]);
    expect(rows[0]).toEqual({ name: 'Evento F03', capacity: 5, price_cents: 5000, status: 'cancelled' });

    // C07-08: resposta tardia
    await makeAttemptDue(t5.ticketId);
    await processAttemptsOf([t5.ticketId]);
    expect((await partner('GET', `/api/partner/tickets/${t5.ticketId}`)).json()).toMatchObject({ status: 'cancelled' });

    // C07-09
    const ci = await post(`/org/events/${ev}/checkin`, orgA.cookie, { code: t6.code });
    expect(ci.body).toMatch(/id="checkin-result"[^>]*>Evento cancelado</);

    // C07-10
    expect(dash(ci.body, 'confirmed')).toBe('0');
    expect(dash(ci.body, 'pending')).toBe('0');
    expect(dash(ci.body, 'checkins')).toBe('0');
    expect(dash(ci.body, 'available')).toBe('0');
    expect(dash(ci.body, 'revenue')).toMatch(/^R\$\s0,00$/);
    expect(dash(ci.body, 'refunded')).toBe('1');
  });

  it('C07-11: B não cancela evento de A (404 genérico, sem dados); evento continua publicado', async () => {
    const ev = await insertEvent({ organizerId: orgA.id });
    const res = await post(`/org/events/${ev}/cancel`, orgB.cookie);
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain('Evento F03');
    expect((await eventStatus(ev)).status).toBe('published');
  });

  it('C07-14: rascunho → 409 com mensagem; sem botão de cancelar no rascunho', async () => {
    const ev = await insertEvent({ organizerId: orgA.id, status: 'draft' });
    const page = await app.inject({ url: `/org/events/${ev}`, headers: { cookie: orgA.cookie } });
    expect(page.body).not.toContain(`action="/org/events/${ev}/cancel"`);
    const res = await post(`/org/events/${ev}/cancel`, orgA.cookie);
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain(MSG_CANCEL_ONLY_PUBLISHED);
    expect((await eventStatus(ev)).status).toBe('draft');
  });

  it('visitante e participante não cancelam', async () => {
    const ev = await insertEvent({ organizerId: orgA.id });
    const anon = await post(`/org/events/${ev}/cancel`, null);
    expect([302, 401, 403]).toContain(anon.statusCode);
    const p = await signup(app);
    const part = await post(`/org/events/${ev}/cancel`, p.cookie);
    expect([302, 401, 403, 404]).toContain(part.statusCode);
    expect((await eventStatus(ev)).status).toBe('published');
  });

  it('X15 (C07-12/13): compra pela API conta no painel e passa no check-in; código de evento de B é inválido', async () => {
    const e8 = await insertEvent({ organizerId: orgA.id, capacity: 3, priceCents: 7500 });
    const c8 = await partnerBuy(e8, APPROVE_FAST);
    await confirm(c8.ticketId);
    const page = await app.inject({ url: `/org/events/${e8}`, headers: { cookie: orgA.cookie } });
    expect(dash(page.body, 'confirmed')).toBe('1');
    expect(dash(page.body, 'available')).toBe('2');
    expect(dash(page.body, 'revenue')).toMatch(/^R\$\s75,00$/);

    const ci = await post(`/org/events/${e8}/checkin`, orgA.cookie, { code: c8.code });
    expect(ci.body).toMatch(/id="checkin-result"[^>]*>Entrada liberada</);
    expect((await partner('GET', `/api/partner/tickets/${c8.ticketId}`)).json()).toMatchObject({ checkedIn: true });

    const e9 = await insertEvent({ organizerId: orgB.id });
    const c9 = await partnerBuy(e9, APPROVE_FAST);
    await confirm(c9.ticketId);
    const bad = await post(`/org/events/${e8}/checkin`, orgA.cookie, { code: c9.code });
    expect(bad.body).toMatch(/id="checkin-result"[^>]*>Ingresso inválido para este evento</);
  });
});
