import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/auth/users.js';
import { query } from '../src/db.js';
import { formatLocalDateTimeInput } from '../src/domain/format.js';
import { newId, newTicketCode } from '../src/ids.js';
import { form, login, signup, uniqueEmail } from './helpers.js';

const PASSWORD = 'segredo1';
const DAY = 86_400_000;
const FUT = formatLocalDateTimeInput(new Date(Date.now() + 30 * DAY));
const PAST = formatLocalDateTimeInput(new Date(Date.now() - DAY));

let app: FastifyInstance;
let orgA: { id: string; cookie: string };
let orgB: { id: string; cookie: string };
let participantCookie: string;

async function newOrganizer(name: string) {
  const id = newId('usr');
  const email = uniqueEmail('org');
  await query(`INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, 'organizer')`, [
    id,
    name,
    email,
    await hashPassword(PASSWORD),
  ]);
  return { id, cookie: await login(app, email, PASSWORD) };
}

const valid = (over: Record<string, string> = {}) => ({
  name: 'Show da Banda',
  startsAt: FUT,
  venue: 'Teatro Municipal',
  capacity: '2',
  price: '100,00',
  ...over,
});

function post(url: string, cookie: string | null, data: Record<string, string> = {}) {
  const f = form(data);
  return app.inject({ method: 'POST', url, payload: f.payload, headers: { ...f.headers, ...(cookie ? { cookie } : {}) } });
}

function get(url: string, cookie?: string) {
  return app.inject({ url, headers: cookie ? { cookie } : {} });
}

async function createAs(cookie: string, over: Record<string, string> = {}): Promise<string> {
  const res = await post('/org/events', cookie, valid({ name: `Evento ${randomTag()}`, ...over }));
  expect(res.statusCode).toBe(302);
  const m = res.headers.location!.toString().match(/^\/org\/events\/(evt_[a-z0-9]+)$/);
  expect(m).not.toBeNull();
  return m![1]!;
}

const randomTag = () => Math.random().toString(36).slice(2, 10);

async function dbEvent(id: string) {
  const { rows } = await query('SELECT * FROM events WHERE id = $1', [id]);
  if (!rows[0]) throw new Error(`evento ${id} não existe`);
  return rows[0];
}

async function countEventsOf(organizerId: string): Promise<number> {
  const { rows } = await query<{ n: number }>('SELECT count(*) AS n FROM events WHERE organizer_id = $1', [organizerId]);
  return rows[0]!.n;
}

/** Fixture de ingressos ocupados (F03 ainda não existe nesta branch). */
async function insertTickets(eventId: string, statuses: string[]) {
  for (const status of statuses) {
    await query(
      `INSERT INTO tickets (id, event_id, buyer_email, code, status, price_cents, channel)
       VALUES ($1, $2, $3, $4, $5, 10000, 'web')`,
      [newId('tkt'), eventId, uniqueEmail('buyer'), newTicketCode(), status],
    );
  }
}

function expectNoEventData(res: LightMyRequestResponse, ev: { name: string; venue: string; id: string }) {
  expect(res.body).not.toContain(ev.name);
  expect(res.body).not.toContain(ev.venue);
  expect(res.body).not.toContain(ev.id);
  expect(res.body).not.toContain('R$');
}

beforeAll(async () => {
  app = await buildApp();
  orgA = await newOrganizer('Organizadora A');
  orgB = await newOrganizer('Organizador B');
  const p = await signup(app);
  participantCookie = p.cookie!;
});

afterAll(async () => {
  await app.close();
});

describe('criar (F02-AC01, AC02, AC03)', () => {
  it('GET /org/events/new mostra o formulário', async () => {
    const res = await get('/org/events/new', orgA.cookie);
    expect(res.statusCode).toBe(200);
    for (const f of ['name', 'startsAt', 'venue', 'capacity', 'price']) expect(res.body).toContain(`name="${f}"`);
  });

  it('válido → 302 para a gestão, nasce Rascunho, mostra R$ 100,00 (C02-01)', async () => {
    const name = `Show ${randomTag()}`;
    const id = await createAs(orgA.cookie, { name: `  ${name}  ` });
    const row = await dbEvent(id);
    expect(row).toMatchObject({ organizer_id: orgA.id, name, status: 'draft', capacity: 2, price_cents: 10000 });

    const page = await get(`/org/events/${id}`, orgA.cookie);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain(name);
    expect(page.body).toMatch(/id="event-status">Rascunho</);
    expect(page.body).toContain('R$ 100,00');
    expect(page.body).toContain(`action="/org/events/${id}/publish"`);
  });

  it.each([
    ['100', 10000],
    ['100.00', 10000],
    ['1.234,56', 123456],
  ])('aceita preço %s', async (price, cents) => {
    const id = await createAs(orgA.cookie, { price });
    expect((await dbEvent(id)).price_cents).toBe(cents);
  });

  it('inválido (lotação 0, preço 0, nome vazio) → 422 com mensagens e valores digitados; nada criado (C02-02)', async () => {
    const before = await countEventsOf(orgA.id);
    const res = await post('/org/events', orgA.cookie, valid({ name: '', capacity: '0', price: '0', venue: 'Lugar X' }));
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain('Informe o nome do evento');
    expect(res.body).toContain('A lotação deve ser um número inteiro maior ou igual a 1');
    expect(res.body).toContain('O preço deve ser um valor em reais maior que zero');
    expect(res.body).toContain('value="Lugar X"');
    expect(await countEventsOf(orgA.id)).toBe(before);
  });

  it.each([
    [{ capacity: '1.5' }, 'A lotação deve ser'],
    [{ capacity: 'abc' }, 'A lotação deve ser'],
    [{ price: '-5' }, 'O preço deve ser'],
    [{ price: 'dez' }, 'O preço deve ser'],
    [{ venue: '   ' }, 'Informe o local'],
    [{ name: 'x'.repeat(201) }, 'no máximo 200'],
    [{ startsAt: 'amanhã' }, 'Informe a data e hora de início'],
  ])('rejeita %j', async (over, msg) => {
    const res = await post('/org/events', orgA.cookie, valid(over));
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain(msg);
  });

  it('data no passado → 422 "data de início precisa estar no futuro"; nada criado (C02-03)', async () => {
    const before = await countEventsOf(orgA.id);
    const res = await post('/org/events', orgA.cookie, valid({ startsAt: PAST }));
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain('data de início precisa estar no futuro');
    expect(await countEventsOf(orgA.id)).toBe(before);
  });
});

describe('editar (F02-AC02, AC05, AC08)', () => {
  it('data no passado → 422; data inalterada (C02-04)', async () => {
    const id = await createAs(orgA.cookie);
    const before = (await dbEvent(id)).starts_at;
    const res = await post(`/org/events/${id}`, orgA.cookie, valid({ startsAt: PAST }));
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain('data de início precisa estar no futuro');
    expect(res.body).toContain(`value="${PAST}"`);
    expect((await dbEvent(id)).starts_at).toEqual(before);
  });

  it('preço 150,00 e lotação 3 → 302; página mostra os novos valores (C02-06)', async () => {
    const id = await createAs(orgA.cookie);
    const res = await post(`/org/events/${id}`, orgA.cookie, valid({ price: '150,00', capacity: '3', name: 'Novo nome' }));
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`/org/events/${id}`);
    const page = await get(`/org/events/${id}`, orgA.cookie);
    expect(page.body).toContain('R$ 150,00');
    expect(page.body).toMatch(/id="event-capacity">3</);
    expect(page.body).toContain('Novo nome');
    expect(await dbEvent(id)).toMatchObject({ price_cents: 15000, capacity: 3, name: 'Novo nome' });
  });

  it('lotação abaixo das ocupadas → 422; igual às ocupadas → aceito (C02-07)', async () => {
    const id = await createAs(orgA.cookie, { capacity: '5' });
    // ocupam vaga: pending + confirmed; não ocupam: declined, cancelled, refunded
    await insertTickets(id, ['pending', 'confirmed', 'declined', 'cancelled', 'refunded']);

    const low = await post(`/org/events/${id}`, orgA.cookie, valid({ capacity: '1' }));
    expect(low.statusCode).toBe(422);
    expect(low.body).toContain('A lotação não pode ser menor que as vagas ocupadas (2)');
    expect((await dbEvent(id)).capacity).toBe(5);

    const exact = await post(`/org/events/${id}`, orgA.cookie, valid({ capacity: '2' }));
    expect(exact.statusCode).toBe(302);
    expect((await dbEvent(id)).capacity).toBe(2);

    const up = await post(`/org/events/${id}`, orgA.cookie, valid({ capacity: '10' }));
    expect(up.statusCode).toBe(302);
    expect((await dbEvent(id)).capacity).toBe(10);
  });

  it('evento cancelado → 409 "Evento cancelado não pode ser editado"', async () => {
    const id = await createAs(orgA.cookie);
    await query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [id]);
    const res = await post(`/org/events/${id}`, orgA.cookie, valid({ capacity: '9' }));
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain('Evento cancelado não pode ser editado');
    expect((await dbEvent(id)).capacity).toBe(2);
  });
});

describe('publicar (F02-AC03)', () => {
  it('draft → Publicado; botão some; republicar → 409 (C02-05)', async () => {
    const id = await createAs(orgA.cookie);
    const res = await post(`/org/events/${id}/publish`, orgA.cookie);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`/org/events/${id}`);
    const page = await get(`/org/events/${id}`, orgA.cookie);
    expect(page.body).toMatch(/id="event-status">Publicado</);
    expect(page.body).not.toContain(`action="/org/events/${id}/publish"`);
    expect((await dbEvent(id)).status).toBe('published');

    const again = await post(`/org/events/${id}/publish`, orgA.cookie);
    expect(again.statusCode).toBe(409);
  });

  it('cancelado não pode ser republicado', async () => {
    const id = await createAs(orgA.cookie);
    await query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [id]);
    const res = await post(`/org/events/${id}/publish`, orgA.cookie);
    expect(res.statusCode).toBe(409);
    expect((await dbEvent(id)).status).toBe('cancelled');
  });
});

describe('página de gestão (F02-AC04)', () => {
  it('tem as seções na ordem e as âncoras #checkin, #dashboard, #cancel (C02-12)', async () => {
    const id = await createAs(orgA.cookie);
    const { body } = await get(`/org/events/${id}`, orgA.cookie);
    const order = ['id="details"', 'id="edit"', 'id="publish"', 'id="checkin"', 'id="dashboard"', 'id="cancel"'];
    const positions = order.map((s) => body.indexOf(s));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });
});

describe('isolamento A×B (F02-AC06, R13, X01)', () => {
  let ev: { id: string; name: string; venue: string };

  beforeAll(async () => {
    const name = `Segredo de A ${randomTag()}`;
    const venue = `Local secreto ${randomTag()}`;
    const id = await createAs(orgA.cookie, { name, venue, capacity: '7', price: '321,00' });
    ev = { id, name, venue };
  });

  it('lista: A vê o evento, B não (C02-08)', async () => {
    const a = await get('/org/events', orgA.cookie);
    expect(a.statusCode).toBe(200);
    expect(a.body).toContain(ev.name);
    expect(a.body).toContain(`href="/org/events/${ev.id}"`);
    const b = await get('/org/events', orgB.cookie);
    expect(b.statusCode).toBe(200);
    expect(b.body).not.toContain(ev.name);
    expect(b.body).not.toContain(ev.id);
  });

  it('B: GET, POST edição e POST publish → 404 genérico sem dados; evento inalterado (C02-09)', async () => {
    const before = await dbEvent(ev.id);
    const getRes = await get(`/org/events/${ev.id}`, orgB.cookie);
    const editRes = await post(`/org/events/${ev.id}`, orgB.cookie, valid({ name: 'Hackeado', capacity: '99' }));
    const invalidEdit = await post(`/org/events/${ev.id}`, orgB.cookie, valid({ capacity: '0' }));
    const pubRes = await post(`/org/events/${ev.id}/publish`, orgB.cookie);
    for (const res of [getRes, editRes, invalidEdit, pubRes]) {
      expect(res.statusCode).toBe(404);
      expect(res.body).toContain('Evento não encontrado');
      expectNoEventData(res, ev);
      expect(res.body).not.toContain('321');
    }
    expect(await dbEvent(ev.id)).toEqual(before);
  });

  it('inexistente → mesmo 404 genérico', async () => {
    const a = await get('/org/events/evt_naoexiste', orgA.cookie);
    expect(a.statusCode).toBe(404);
    expect(a.body).toContain('Evento não encontrado');
    expect((await post('/org/events/evt_naoexiste', orgA.cookie, valid())).statusCode).toBe(404);
    expect((await post('/org/events/evt_naoexiste/publish', orgA.cookie)).statusCode).toBe(404);
  });

  it('participante → 403; visitante → 302 /login; sem dados do evento (C02-10)', async () => {
    const urls: Array<[string, 'GET' | 'POST']> = [
      ['/org/events', 'GET'],
      ['/org/events/new', 'GET'],
      [`/org/events/${ev.id}`, 'GET'],
      ['/org/events', 'POST'],
      [`/org/events/${ev.id}`, 'POST'],
      [`/org/events/${ev.id}/publish`, 'POST'],
    ];
    for (const [url, method] of urls) {
      const p =
        method === 'GET' ? await get(url, participantCookie) : await post(url, participantCookie, valid());
      expect(p.statusCode).toBe(403);
      expect(p.body).toContain('Acesso restrito');
      expectNoEventData(p, ev);

      const v = method === 'GET' ? await get(url) : await post(url, null, valid());
      expect(v.statusCode).toBe(302);
      expect(v.headers.location).toMatch(/^\/login/);
      expect(v.body).not.toContain(ev.name);
    }
    expect((await dbEvent(ev.id)).status).toBe('draft');
  });
});
