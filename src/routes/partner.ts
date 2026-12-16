// F05 — API de parceiros (contrato fixo do brief, docs/BRIEF.md "API de parceiros").
// Rotas só traduzem HTTP ↔ domínio: vagas e compra vêm de F02/F03.
import { timingSafeEqual } from 'node:crypto';
import type { FastifyError, FastifyInstance } from 'fastify';
import { config } from '../config.js';
import { formatStartsAtIso, listOnSaleEvents } from '../domain/events.js';
import { purchaseTicket } from '../domain/purchases.js';
import { getTicket, seatStats } from '../domain/tickets.js';

const UNAUTHORIZED = { error: 'unauthorized' } as const;
const INVALID_REQUEST = { error: 'invalid_request' } as const;
const PURCHASE_ERROR_STATUS = { invalid_request: 422, event_not_available: 404, sold_out: 409 } as const;

function validKey(header: unknown): boolean {
  if (typeof header !== 'string') return false;
  const given = Buffer.from(header);
  const expected = Buffer.from(config.PARTNER_API_KEY);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Corpo cru (texto) → objeto JSON, ou null se não for um objeto JSON. */
function parseBody(raw: unknown): Record<string, unknown> | null {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

async function partnerApi(app: FastifyInstance): Promise<void> {
  // Autenticação antes de qualquer parsing/validação: vale para toda rota e todo corpo.
  app.addHook('onRequest', async (req, reply) => {
    if (!validKey(req.headers['x-api-key'])) return reply.code(401).send(UNAUTHORIZED);
  });

  // Qualquer content-type é lido como texto; o JSON é interpretado na rota (erro → 422).
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'string' }, (_req, body, done) => done(null, body));

  // Erros do Fastify (corpo grande demais, content-type inválido...) viram 422 invalid_request.
  app.setErrorHandler((err: FastifyError, req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 400 && status < 500) return reply.code(422).send(INVALID_REQUEST);
    req.log.error(err);
    return reply.code(500).send({ error: 'internal_error' });
  });

  app.get('/events', async () => {
    const events = await listOnSaleEvents();
    return Promise.all(
      events.map(async (e) => ({
        id: e.id,
        name: e.name,
        startsAt: formatStartsAtIso(e.startsAt),
        priceCents: e.priceCents,
        availableSeats: (await seatStats(e.id)).available,
      })),
    );
  });

  app.post<{ Params: { eventId: string } }>('/events/:eventId/purchases', async (req, reply) => {
    const body = parseBody(req.body);
    if (!body) return reply.code(422).send(INVALID_REQUEST);

    const result = await purchaseTicket({
      eventId: req.params.eventId,
      buyerEmail: body.buyerEmail,
      cardNumber: body.cardNumber,
      channel: 'partner',
    });
    if (!result.ok) return reply.code(PURCHASE_ERROR_STATUS[result.error]).send({ error: result.error });

    const { id, code, status } = result.ticket;
    return reply.code(202).send({ ticketId: id, code, status });
  });

  app.get<{ Params: { ticketId: string } }>('/tickets/:ticketId', async (req, reply) => {
    const t = await getTicket(req.params.ticketId);
    if (!t) return reply.code(404).send({ error: 'ticket_not_found' });
    return { ticketId: t.id, code: t.code, eventId: t.eventId, status: t.status, checkedIn: t.checkedIn };
  });
}

export async function partnerRoutes(app: FastifyInstance): Promise<void> {
  await app.register(partnerApi, { prefix: '/api/partner' });
}
