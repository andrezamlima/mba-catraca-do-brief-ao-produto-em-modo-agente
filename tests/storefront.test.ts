// F04 — Vitrine & Meus ingressos (integração com app.inject; GATEWAY_DELAY_SCALE=0.01 nos testes).
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/auth/users.js';
import { query } from '../src/db.js';
import { formatLocalDateTimeInput } from '../src/domain/format.js';
import { processDueAttempts } from '../src/domain/gatewayWorker.js';
import { purchaseTicket } from '../src/domain/purchases.js';
import { newId } from '../src/ids.js';
import { makeAttemptDue } from './eventFixtures.js';
import { form, login, signup, uniqueEmail } from './helpers.js';

const PASSWORD = 'segredo1';
const DAY = 86_400_000;
const FUT = formatLocalDateTimeInput(new Date(Date.now() + 30 * DAY));
const OK_CARD = '4000000000000001';
const SLOW_DECLINE_CARD = '4000000000000004';
const CODE_RE = /^[A-Z0-9]{8}$/;

let app: FastifyInstance;
let orgCookie: string;

function get(url: string, cookie?: string | null) {
  return app.inject({ url, headers: cookie ? { cookie } : {} });
}

function post(url: string, cookie: string | null, data: Record<string, string> = {}) {
  const f = form(data);
  return app.inject({ method: 'POST', url, payload: f.payload, headers: { ...f.headers, ...(cookie ? { cookie } : {}) } });
}

const tag = () => Math.random().toString(36).slice(2, 10);

/** Cria o evento pela área do organizador (F02) e, se pedido, publica. */
async function createEvent(opts: { capacity?: number; price?: string; publish?: boolean } = {}) {
  const name = `Show ${tag()}`;
  const res = await post('/org/events', orgCookie, {
    name,
    startsAt: FUT,
    venue: 'Bar do Zé',
    capacity: String(opts.capacity ?? 2),
    price: opts.price ?? '100,00',
  });
  expect(res.statusCode).toBe(302);
  const id = res.headers.location!.toString().split('/').pop()!;
  if (opts.publish ?? true) expect((await post(`/org/events/${id}/publish`, orgCookie)).statusCode).toBe(302);
  return { id, name };
}

async function newParticipant(): Promise<string> {
  const { res, cookie } = await signup(app, 'Participante Teste', uniqueEmail('part'));
  expect(res.statusCode).toBe(302);
  return cookie!;
}

/** Linhas de "Meus ingressos": [código, status da API]. */
function ticketRows(html: string): { code: string; status: string }[] {
  return [...html.matchAll(/data-ticket-code="([^"]+)" data-status="([^"]+)"/g)].map((m) => ({
    code: m[1]!,
    status: m[2]!,
  }));
}

async function ticketCount(eventId: string): Promise<number> {
  const { rows } = await query<{ n: number }>('SELECT count(*) AS n FROM tickets WHERE event_id = $1', [eventId]);
  return rows[0]!.n;
}

async function buyWeb(eventId: string, cookie: string, cardNumber = OK_CARD) {
  return post(`/events/${eventId}/purchase`, cookie, { cardNumber });
}

beforeAll(async () => {
  app = await buildApp();
  const email = uniqueEmail('org');
  await query(`INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, 'Org F04', $2, $3, 'organizer')`, [
    newId('usr'),
    email,
    await hashPassword(PASSWORD),
  ]);
  orgCookie = await login(app, email, PASSWORD);
});

afterAll(async () => {
  await app.close();
});

describe('vitrine (R02)', () => {
  it('rascunho fica fora da vitrine e o detalhe é 404; publicado aparece com preço e vagas', async () => {
    const e = await createEvent({ publish: false, capacity: 2, price: '100,00' });
    expect((await get('/')).body).not.toContain(e.id);
    const detail = await get(`/events/${e.id}`);
    expect(detail.statusCode).toBe(404);
    expect(detail.body).not.toContain(e.name);

    expect((await post(`/org/events/${e.id}/publish`, orgCookie)).statusCode).toBe(302);
    const home = await get('/');
    expect(home.statusCode).toBe(200);
    const card = home.body.match(new RegExp(`<li class="card" data-event-id="${e.id}">[\\s\\S]*?</li>`))?.[0];
    expect(card).toBeDefined();
    expect(card).toContain(e.name);
    expect(card).toContain(`href="/events/${e.id}"`);
    expect(card).toContain('R$ 100,00');
    expect(card).toContain('Bar do Zé');
    expect(card).toContain('data-available="2"');
  });

  it('evento cancelado sai da vitrine e o detalhe é 404', async () => {
    const e = await createEvent();
    await query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [e.id]);
    expect((await get('/')).body).not.toContain(e.id);
    expect((await get(`/events/${e.id}`)).statusCode).toBe(404);
  });

  it('detalhe: visitante vê "Entre para comprar"; participante vê o formulário; organizador só os dados', async () => {
    const e = await createEvent();
    const visitor = await get(`/events/${e.id}`);
    expect(visitor.statusCode).toBe(200);
    expect(visitor.body).toContain('Entre para comprar');
    expect(visitor.body).not.toContain('id="purchase-form"');

    const participant = await get(`/events/${e.id}`, await newParticipant());
    expect(participant.body).toContain('id="purchase-form"');
    expect(participant.body).toContain('R$ 100,00');

    const organizer = await get(`/events/${e.id}`, orgCookie);
    expect(organizer.statusCode).toBe(200);
    expect(organizer.body).toContain(e.name);
    expect(organizer.body).not.toContain('id="purchase-form"');
    expect(organizer.body).not.toContain('Entre para comprar');
  });
});

describe('compra pela vitrine (R06, R08, R09)', () => {
  it('compra → Meus ingressos pendente → worker → confirmado', async () => {
    const e = await createEvent();
    const cookie = await newParticipant();
    const res = await buyWeb(e.id, cookie);
    expect(res.statusCode).toBe(302);
    const location = res.headers.location!.toString();
    const code = new URL(location, 'http://x').searchParams.get('nova')!;
    expect(location.startsWith('/my-tickets?nova=')).toBe(true);
    expect(code).toMatch(CODE_RE);

    const pending = await get(location, cookie);
    expect(pending.statusCode).toBe(200);
    expect(pending.body).toContain('Compra registrada: pendente');
    expect(ticketRows(pending.body)).toEqual([{ code, status: 'pending' }]);
    const row = pending.body.match(new RegExp(`<tr data-ticket-code="${code}"[\\s\\S]*?</tr>`))![0];
    expect(row).toContain(e.name);
    expect(row).toContain('>pendente<');

    const { rows } = await query<{ id: string; user_id: string; channel: string }>(
      'SELECT id, user_id, channel FROM tickets WHERE code = $1',
      [code],
    );
    expect(rows[0]!.channel).toBe('web');
    expect(rows[0]!.user_id).not.toBeNull();
    // Atraso real do gateway escalado por GATEWAY_DELAY_SCALE=0.01 (2–5 s → 20–50 ms).
    await new Promise((r) => setTimeout(r, 100));
    await processDueAttempts();

    const confirmed = await get('/my-tickets', cookie);
    expect(ticketRows(confirmed.body)).toEqual([{ code, status: 'confirmed' }]);
    expect(confirmed.body).toContain('>confirmado<');
  });

  it('Meus ingressos lista os mais recentes primeiro', async () => {
    const e = await createEvent({ capacity: 3 });
    const cookie = await newParticipant();
    const codes: string[] = [];
    for (let i = 0; i < 2; i++) {
      const res = await buyWeb(e.id, cookie);
      codes.push(new URL(res.headers.location!.toString(), 'http://x').searchParams.get('nova')!);
    }
    expect(ticketRows((await get('/my-tickets', cookie)).body).map((r) => r.code)).toEqual([codes[1], codes[0]]);
  });

  it('cartão inválido → 422 com a mensagem e nenhum ingresso criado', async () => {
    const e = await createEvent();
    const cookie = await newParticipant();
    for (const cardNumber of ['123', '', '400000000000000a', '40000000000000011']) {
      const res = await buyWeb(e.id, cookie, cardNumber);
      expect(res.statusCode).toBe(422);
      expect(res.body).toContain('Número do cartão deve ter 16 dígitos');
      expect(res.body).toContain('id="purchase-form"');
    }
    expect(await ticketCount(e.id)).toBe(0);
    expect(ticketRows((await get('/my-tickets', cookie)).body)).toEqual([]);
  });

  it('compra em evento indisponível (rascunho/inexistente) → 404 "Evento indisponível"', async () => {
    const draft = await createEvent({ publish: false });
    const cookie = await newParticipant();
    for (const id of [draft.id, 'evt_inexistente']) {
      const res = await buyWeb(id, cookie);
      expect(res.statusCode).toBe(404);
      expect(res.body).toContain('Evento indisponível');
    }
    expect(await ticketCount(draft.id)).toBe(0);
  });
});

describe('esgotado (R05, R07, R08)', () => {
  it('pendente de outro canal lota: formulário some, POST → 409; recusa libera a vaga e o formulário volta', async () => {
    const e = await createEvent({ capacity: 1 });
    const cookie = await newParticipant();

    // "Outra compra" (como a CLI de F03 / API de parceiros): pendente, cartão lento recusado.
    const other = await purchaseTicket({
      eventId: e.id,
      buyerEmail: uniqueEmail('outro'),
      cardNumber: SLOW_DECLINE_CARD,
      channel: 'partner',
    });
    if (!other.ok) throw new Error('compra de outro canal falhou');

    const page = await get(`/events/${e.id}`, cookie);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('<p class="error" id="sold-out">Ingressos esgotados</p>');
    expect(page.body).not.toContain('id="purchase-form"');
    expect((await get('/')).body).toMatch(new RegExp(`data-event-id="${e.id}"[\\s\\S]*?Ingressos esgotados`));

    const res = await buyWeb(e.id, cookie);
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain('Ingressos esgotados');
    expect(res.body).not.toContain('id="purchase-form"');
    expect(await ticketCount(e.id)).toBe(1);
    expect(ticketRows((await get('/my-tickets', cookie)).body)).toEqual([]);

    // Gateway recusa → vaga liberada → formulário volta e a compra passa.
    await makeAttemptDue(other.ticket.id);
    await processDueAttempts();
    const again = await get(`/events/${e.id}`, cookie);
    expect(again.body).toContain('id="purchase-form"');
    expect(again.body).not.toContain('id="sold-out"');
    expect((await buyWeb(e.id, cookie)).statusCode).toBe(302);
  });

  it('visitante também vê "Ingressos esgotados" no lugar da compra', async () => {
    const e = await createEvent({ capacity: 1 });
    expect((await buyWeb(e.id, await newParticipant())).statusCode).toBe(302);
    const page = await get(`/events/${e.id}`);
    expect(page.body).toContain('id="sold-out"');
    expect(page.body).not.toContain('Entre para comprar');
  });
});

describe('acesso e isolamento (R09)', () => {
  it('Meus ingressos de um participante não mostra os ingressos de outro', async () => {
    const e = await createEvent();
    const a = await newParticipant();
    const b = await newParticipant();
    const res = await buyWeb(e.id, a);
    const code = new URL(res.headers.location!.toString(), 'http://x').searchParams.get('nova')!;
    expect((await get('/my-tickets', a)).body).toContain(code);
    const other = await get(`/my-tickets?nova=${code}`, b);
    expect(other.statusCode).toBe(200);
    expect(other.body).not.toContain(code);
    expect(ticketRows(other.body)).toEqual([]);
  });

  it('visitante: POST de compra e GET /my-tickets → 302 /login; nenhum ingresso criado', async () => {
    const e = await createEvent();
    const buy = await post(`/events/${e.id}/purchase`, null, { cardNumber: OK_CARD });
    expect(buy.statusCode).toBe(302);
    expect(buy.headers.location).toBe(`/login?next=${encodeURIComponent(`/events/${e.id}`)}`);
    const mine = await get('/my-tickets');
    expect(mine.statusCode).toBe(302);
    expect(mine.headers.location!.toString().startsWith('/login')).toBe(true);
    expect(await ticketCount(e.id)).toBe(0);
  });

  it('organizador não compra nem acessa Meus ingressos (403)', async () => {
    const e = await createEvent();
    expect((await post(`/events/${e.id}/purchase`, orgCookie, { cardNumber: OK_CARD })).statusCode).toBe(403);
    expect((await get('/my-tickets', orgCookie)).statusCode).toBe(403);
    expect(await ticketCount(e.id)).toBe(0);
  });
});
