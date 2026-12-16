// F05 — API de parceiros: contrato fixo do brief (docs/BRIEF.md "API de parceiros").
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';
import { query } from '../src/db.js';
import { processDueAttempts } from '../src/domain/gatewayWorker.js';
import { purchaseTicket } from '../src/domain/purchases.js';
import { TICKET_CODE_ALPHABET } from '../src/ids.js';
import { insertEvent, makeAttemptDue, processAttemptsOf } from './eventFixtures.js';
import { uniqueEmail } from './helpers.js';

const KEY = config.PARTNER_API_KEY;
const OK_CARD = '4000000000000001';
const DECLINE_CARD = '4000000000000004';

let app: FastifyInstance;
beforeAll(async () => {
  app = await buildApp();
});
afterAll(async () => {
  await app.close();
});

type Listed = { id: string; name: string; startsAt: string; priceCents: number; availableSeats: number };

async function listEvents(): Promise<Listed[]> {
  const res = await app.inject({ method: 'GET', url: '/api/partner/events', headers: { 'x-api-key': KEY } });
  expect(res.statusCode).toBe(200);
  return res.json();
}

function buy(eventId: string, payload: unknown, headers: Record<string, string> = {}) {
  return app.inject({
    method: 'POST',
    url: `/api/partner/events/${eventId}/purchases`,
    headers: { 'x-api-key': KEY, 'content-type': 'application/json', ...headers },
    payload: typeof payload === 'string' ? payload : JSON.stringify(payload),
  });
}

const validBody = (card = OK_CARD) => ({ buyerEmail: uniqueEmail('api'), cardNumber: card });

describe('autenticação (X-Api-Key)', () => {
  const routes = [
    { method: 'GET' as const, url: '/api/partner/events' },
    { method: 'POST' as const, url: '/api/partner/events/evt_qualquer/purchases' },
    { method: 'GET' as const, url: '/api/partner/tickets/tkt_qualquer' },
  ];
  const keys: [string, Record<string, string>][] = [
    ['sem chave', {}],
    ['chave errada', { 'x-api-key': 'errada' }],
    ['chave vazia', { 'x-api-key': '' }],
    ['prefixo da chave', { 'x-api-key': KEY.slice(0, -1) }],
  ];
  for (const r of routes) {
    for (const [label, headers] of keys) {
      it(`${r.method} ${r.url} ${label} → 401 unauthorized`, async () => {
        const res = await app.inject({
          ...r,
          headers: { ...headers, 'content-type': 'application/json' },
          payload: r.method === 'POST' ? JSON.stringify(validBody()) : undefined,
        });
        expect(res.statusCode).toBe(401);
        expect(res.json()).toEqual({ error: 'unauthorized' });
      });
    }
  }

  it('401 vem antes da validação do corpo (corpo inválido, sem chave)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/partner/events/evt_x/purchases',
      headers: { 'content-type': 'application/json' },
      payload: 'nao-json',
    });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'unauthorized' });
  });
});

describe('GET /api/partner/events', () => {
  it('lista só publicados, com exatamente os 5 campos', async () => {
    const pub = await insertEvent({ capacity: 2, priceCents: 10000 });
    const draft = await insertEvent({ status: 'draft' });
    const cancelled = await insertEvent({ status: 'cancelled' });
    const list = await listEvents();
    const ids = list.map((e) => e.id);
    expect(ids).toContain(pub);
    expect(ids).not.toContain(draft);
    expect(ids).not.toContain(cancelled);

    const item = list.find((e) => e.id === pub)!;
    expect(Object.keys(item).sort()).toEqual(['availableSeats', 'id', 'name', 'priceCents', 'startsAt']);
    expect(item).toMatchObject({ id: pub, name: 'Evento F03', priceCents: 10000, availableSeats: 2 });
    expect(item.startsAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/);
  });

  it('availableSeats desconta pendentes e devolve a vaga após a recusa', async () => {
    const eventId = await insertEvent({ capacity: 2 });
    const res = await buy(eventId, validBody(DECLINE_CARD));
    expect(res.statusCode).toBe(202);
    const seats = async () => (await listEvents()).find((e) => e.id === eventId)!.availableSeats;
    expect(await seats()).toBe(1);

    await makeAttemptDue(res.json().ticketId);
    await processAttemptsOf([res.json().ticketId]);
    expect(await seats()).toBe(2);
  });
});

describe('POST /api/partner/events/:eventId/purchases', () => {
  it('202 {ticketId, code, status:"pending"} e o ingresso nasce no canal partner', async () => {
    const eventId = await insertEvent();
    const res = await buy(eventId, validBody());
    expect(res.statusCode).toBe(202);
    const body = res.json();
    expect(Object.keys(body).sort()).toEqual(['code', 'status', 'ticketId']);
    expect(body.status).toBe('pending');
    expect(body.ticketId).toMatch(/^tkt_/);
    expect(body.code).toMatch(new RegExp(`^[${TICKET_CODE_ALPHABET}]{8}$`));
    const { rows } = await query<{ channel: string; user_id: string | null }>(
      'SELECT channel, user_id FROM tickets WHERE id = $1',
      [body.ticketId],
    );
    expect(rows[0]).toEqual({ channel: 'partner', user_id: null });
  });

  it('corpos inválidos → 422 invalid_request', async () => {
    const eventId = await insertEvent();
    const invalid: unknown[] = [
      { buyerEmail: 'x@y.com', cardNumber: '123' },
      { cardNumber: OK_CARD },
      { buyerEmail: 'x@y.com' },
      { buyerEmail: 'nao-email', cardNumber: OK_CARD },
      { buyerEmail: 'x@y.com', cardNumber: 4000000000000001 },
      { buyerEmail: 'x@y.com', cardNumber: '4000 0000 0000 0001' },
      'nao-json',
      '{"buyerEmail":',
      '[]',
      'null',
      '"texto"',
      '',
    ];
    for (const payload of invalid) {
      const res = await buy(eventId, payload);
      expect({ payload, status: res.statusCode, body: res.json() }).toEqual({
        payload,
        status: 422,
        body: { error: 'invalid_request' },
      });
    }
  });

  it('422 também sem content-type, com content-type de texto ou de formulário', async () => {
    const eventId = await insertEvent();
    for (const ct of ['text/plain', 'application/x-www-form-urlencoded', 'application/xml']) {
      const res = await buy(eventId, 'nao-json', { 'content-type': ct });
      expect({ ct, status: res.statusCode, body: res.json() }).toEqual({ ct, status: 422, body: { error: 'invalid_request' } });
    }
    const noBody = await app.inject({
      method: 'POST',
      url: `/api/partner/events/${eventId}/purchases`,
      headers: { 'x-api-key': KEY },
    });
    expect(noBody.statusCode).toBe(422);
    expect(noBody.json()).toEqual({ error: 'invalid_request' });
  });

  it('JSON válido com content-type text/plain é aceito', async () => {
    const eventId = await insertEvent();
    const res = await buy(eventId, validBody(), { 'content-type': 'text/plain' });
    expect(res.statusCode).toBe(202);
  });

  it('evento inexistente, rascunho ou cancelado → 404 event_not_available', async () => {
    const ids = ['evt_naoexiste', await insertEvent({ status: 'draft' }), await insertEvent({ status: 'cancelled' })];
    for (const id of ids) {
      const res = await buy(id, validBody());
      expect({ id, status: res.statusCode, body: res.json() }).toEqual({
        id,
        status: 404,
        body: { error: 'event_not_available' },
      });
    }
  });

  it('sem vaga → 409 sold_out', async () => {
    const eventId = await insertEvent({ capacity: 1 });
    expect((await buy(eventId, validBody())).statusCode).toBe(202);
    const res = await buy(eventId, validBody());
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'sold_out' });
  });

  it('ordem dos erros: 422 → 404 → 409', async () => {
    const full = await insertEvent({ capacity: 1 });
    expect((await buy(full, validBody())).statusCode).toBe(202);
    const draft = await insertEvent({ status: 'draft' });

    // corpo inválido vence evento inexistente/rascunho/lotado
    for (const id of ['evt_naoexiste', draft, full]) {
      const res = await buy(id, { buyerEmail: 'x@y.com', cardNumber: '123' });
      expect({ id, status: res.statusCode }).toEqual({ id, status: 422 });
    }
    // evento indisponível vence (não há vaga a checar)
    expect((await buy('evt_naoexiste', validBody())).statusCode).toBe(404);
    // corpo válido em evento lotado
    expect((await buy(full, validBody())).statusCode).toBe(409);
  });
});

describe('GET /api/partner/tickets/:ticketId', () => {
  it('ingresso da API: 5 campos; vira confirmed após o gateway', async () => {
    const eventId = await insertEvent();
    const { ticketId, code } = (await buy(eventId, validBody())).json();
    const get = () => app.inject({ method: 'GET', url: `/api/partner/tickets/${ticketId}`, headers: { 'x-api-key': KEY } });

    let res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ticketId, code, eventId, status: 'pending', checkedIn: false });

    await makeAttemptDue(ticketId);
    await processDueAttempts();
    res = await get();
    expect(res.json()).toEqual({ ticketId, code, eventId, status: 'confirmed', checkedIn: false });
  });

  it('ingresso da vitrine (channel web) também é consultável', async () => {
    const eventId = await insertEvent();
    const r = await purchaseTicket({ eventId, buyerEmail: uniqueEmail('web'), cardNumber: OK_CARD, channel: 'web' });
    if (!r.ok) throw new Error('compra web falhou');
    await query('UPDATE tickets SET checked_in = true, checked_in_at = now() WHERE id = $1', [r.ticket.id]);
    const res = await app.inject({ method: 'GET', url: `/api/partner/tickets/${r.ticket.id}`, headers: { 'x-api-key': KEY } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ticketId: r.ticket.id, code: r.ticket.code, eventId, status: 'pending', checkedIn: true });
  });

  it('inexistente → 404 ticket_not_found', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/partner/tickets/tkt_naoexiste', headers: { 'x-api-key': KEY } });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'ticket_not_found' });
  });
});

describe('R07 via HTTP: 30 compras simultâneas, lotação 5', () => {
  let server: FastifyInstance;
  let base: string;
  beforeAll(async () => {
    server = await buildApp();
    base = await server.listen({ port: 0, host: '127.0.0.1' });
  });
  afterAll(async () => {
    await server.close();
  });

  it('2 eventos novos × 30 requisições em paralelo → 5×202 + 25×409', { timeout: 60_000 }, async () => {
    for (let round = 1; round <= 2; round++) {
      const eventId = await insertEvent({ capacity: 5 });
      const statuses = await Promise.all(
        Array.from({ length: 30 }, async (_, i) => {
          const res = await fetch(`${base}/api/partner/events/${eventId}/purchases`, {
            method: 'POST',
            headers: { 'X-Api-Key': KEY, 'Content-Type': 'application/json' },
            body: JSON.stringify({ buyerEmail: `carga${round}-${i}@example.com`, cardNumber: OK_CARD }),
          });
          await res.arrayBuffer();
          return res.status;
        }),
      );
      const count = (s: number) => statuses.filter((x) => x === s).length;
      expect({ round, c202: count(202), c409: count(409), total: statuses.length }).toEqual({
        round,
        c202: 5,
        c409: 25,
        total: 30,
      });
      const { rows } = await query<{ n: number }>('SELECT count(*) AS n FROM tickets WHERE event_id = $1', [eventId]);
      expect(rows[0]!.n).toBe(5);
    }
  });
});
