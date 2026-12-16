import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/auth/users.js';
import { query } from '../src/db.js';
import { eventDashboard } from '../src/domain/dashboard.js';
import { newId, newTicketCode } from '../src/ids.js';
import { insertEvent } from './eventFixtures.js';
import { login, uniqueEmail } from './helpers.js';

type Status = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';

async function insertTicket(
  eventId: string,
  status: Status,
  opts: { checkedIn?: boolean; priceCents?: number; channel?: 'web' | 'partner' } = {},
) {
  await query(
    `INSERT INTO tickets (id, event_id, buyer_email, code, status, checked_in, price_cents, channel)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      newId('tkt'),
      eventId,
      uniqueEmail('buyer'),
      newTicketCode(),
      status,
      opts.checkedIn ?? false,
      opts.priceCents ?? 10000,
      opts.channel ?? 'web',
    ],
  );
}

describe('eventDashboard (R12)', () => {
  it('evento sem ingressos: tudo zero e vagas = lotação', async () => {
    const ev = await insertEvent({ capacity: 4 });
    expect(await eventDashboard(ev)).toEqual({
      confirmed: 0,
      pending: 0,
      checkins: 0,
      available: 4,
      revenueCents: 0,
      refunded: 0,
    });
  });

  it('mix de status, preços e canais', async () => {
    const ev = await insertEvent({ capacity: 10 });
    await insertTicket(ev, 'confirmed', { priceCents: 10000, checkedIn: true, channel: 'web' });
    await insertTicket(ev, 'confirmed', { priceCents: 15000, channel: 'partner' });
    await insertTicket(ev, 'confirmed', { priceCents: 15000, channel: 'web' });
    await insertTicket(ev, 'pending', { priceCents: 15000, channel: 'partner' });
    await insertTicket(ev, 'declined', { priceCents: 99999 });
    await insertTicket(ev, 'declined', { priceCents: 99999, checkedIn: false });
    await insertTicket(ev, 'cancelled', { priceCents: 77777 });
    expect(await eventDashboard(ev)).toEqual({
      confirmed: 3, // inclusive o com check-in
      pending: 1,
      checkins: 1,
      available: 6, // 10 − (3 confirmados + 1 pendente); recusados/cancelados liberam vaga
      revenueCents: 40000, // 100 + 150 + 150; pendente/recusado/cancelado não somam
      refunded: 0,
    });
  });

  it('evento cancelado: estornado não é receita, check-in de estornado não conta, vagas 0', async () => {
    const ev = await insertEvent({ capacity: 5 });
    await insertTicket(ev, 'refunded', { priceCents: 10000, checkedIn: true });
    await insertTicket(ev, 'cancelled', { priceCents: 10000 });
    await query(`UPDATE events SET status = 'cancelled' WHERE id = $1`, [ev]);
    expect(await eventDashboard(ev)).toEqual({
      confirmed: 0,
      pending: 0,
      checkins: 0,
      available: 0,
      revenueCents: 0,
      refunded: 1,
    });
  });

  it('não mistura eventos', async () => {
    const e1 = await insertEvent({ capacity: 2 });
    const e2 = await insertEvent({ capacity: 2 });
    await insertTicket(e2, 'confirmed', { priceCents: 5000 });
    expect((await eventDashboard(e1)).confirmed).toBe(0);
    expect((await eventDashboard(e2)).revenueCents).toBe(5000);
  });
});

describe('painel na página de gestão', () => {
  const PASSWORD = 'segredo1';
  let app: FastifyInstance;
  const orgs: Record<'a' | 'b', { id: string; cookie: string }> = {} as never;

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

  beforeAll(async () => {
    app = await buildApp();
    orgs.a = await newOrganizer();
    orgs.b = await newOrganizer();
  });
  afterAll(async () => {
    await app.close();
  });

  it('mostra os seis números com os rótulos do brief e a receita em R$', async () => {
    const ev = await insertEvent({ organizerId: orgs.a.id, capacity: 3 });
    await insertTicket(ev, 'confirmed', { priceCents: 10000 });
    await insertTicket(ev, 'confirmed', { priceCents: 25000, checkedIn: true });
    await insertTicket(ev, 'pending');
    const res = await app.inject({ url: `/org/events/${ev}`, headers: { cookie: orgs.a.cookie } });
    expect(res.statusCode).toBe(200);
    const dd = (id: string) => res.body.match(new RegExp(`id="dash-${id}">([^<]*)<`))?.[1];
    expect({
      confirmed: dd('confirmed'),
      pending: dd('pending'),
      checkins: dd('checkins'),
      available: dd('available'),
      revenue: dd('revenue'),
      refunded: dd('refunded'),
    }).toEqual({ confirmed: '2', pending: '1', checkins: '1', available: '0', revenue: 'R$ 350,00', refunded: '0' });
    for (const label of ['Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados']) {
      expect(res.body).toContain(`<dt>${label}</dt>`);
    }
  });

  it('B não vê o painel de A (404, sem números)', async () => {
    const ev = await insertEvent({ organizerId: orgs.a.id });
    await insertTicket(ev, 'confirmed', { priceCents: 12345 });
    const res = await app.inject({ url: `/org/events/${ev}`, headers: { cookie: orgs.b.cookie } });
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain('dash-');
    expect(res.body).not.toContain('123,45');
    expect(res.body).not.toContain('Evento F03');
  });
});
