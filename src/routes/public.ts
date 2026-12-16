import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { currentUser, requireParticipant, type CurrentUser } from '../auth/index.js';
import { formatBRL, formatDateTimeBR, getOnSaleEvent, listOnSaleEvents, type EventRow } from '../domain/events.js';
import { purchaseTicket } from '../domain/purchases.js';
import { listTicketsForUser, seatStats, STATUS_LABEL } from '../domain/tickets.js';

// F04 — Vitrine & Meus ingressos (R02, R06, R07, R09). As regras ficam no domínio (F02/F03);
// aqui só se traduz HTTP ↔ domínio.

type IdParams = { Params: { id: string } };

export const MSG_SOLD_OUT = 'Ingressos esgotados';
export const MSG_INVALID_CARD = 'Número do cartão deve ter 16 dígitos';
export const MSG_EVENT_UNAVAILABLE = 'Evento indisponível';

const viewHelpers = { formatBRL, formatDateTimeBR, STATUS_LABEL };

function eventUnavailable(reply: FastifyReply): FastifyReply {
  return reply.code(404).view('error.ejs', { title: MSG_EVENT_UNAVAILABLE, message: MSG_EVENT_UNAVAILABLE });
}

async function renderEventPage(
  reply: FastifyReply,
  event: EventRow,
  user: CurrentUser | null,
  opts: { code?: number; error?: string | null } = {},
): Promise<FastifyReply> {
  const { available } = await seatStats(event.id);
  return reply.code(opts.code ?? 200).view('event.ejs', {
    ...viewHelpers,
    title: event.name,
    event,
    available,
    user,
    error: opts.error ?? null,
  });
}

/** Visitante que tenta comprar volta para a página do evento depois do login (não para o POST). */
async function purchaseGuard(req: FastifyRequest<IdParams>, reply: FastifyReply): Promise<void> {
  if (!(await currentUser(req))) {
    await reply.redirect(`/login?next=${encodeURIComponent(`/events/${req.params.id}`)}`, 302);
    return;
  }
  await requireParticipant(req, reply);
}

export async function publicRoutes(app: FastifyInstance): Promise<void> {
  // Vitrine (R02): só publicados e não cancelados, com vagas disponíveis (R05).
  app.get('/', async (_req, reply) => {
    const events = await listOnSaleEvents();
    const cards = await Promise.all(
      events.map(async (event) => ({ event, available: (await seatStats(event.id)).available })),
    );
    return reply.view('index.ejs', { ...viewHelpers, title: 'Vitrine', cards });
  });

  // Detalhe do evento: formulário de compra ou `Ingressos esgotados` (R07).
  app.get<IdParams>('/events/:id', async (req, reply) => {
    const event = await getOnSaleEvent(req.params.id);
    if (!event) return eventUnavailable(reply);
    return renderEventPage(reply, event, await currentUser(req));
  });

  // Compra pela vitrine (R06): responde sem esperar o gateway.
  app.post<IdParams>('/events/:id/purchase', { preHandler: purchaseGuard }, async (req, reply) => {
    const user = (await currentUser(req))!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const cardNumber = typeof body.cardNumber === 'string' ? body.cardNumber.replace(/\s+/g, '') : body.cardNumber;

    const result = await purchaseTicket({
      eventId: req.params.id,
      buyerEmail: user.email,
      cardNumber,
      userId: user.id,
      channel: 'web',
    });
    if (result.ok) return reply.redirect(`/my-tickets?nova=${encodeURIComponent(result.ticket.code)}`, 302);

    if (result.error === 'event_not_available') return eventUnavailable(reply);
    const event = await getOnSaleEvent(req.params.id);
    if (!event) return eventUnavailable(reply);
    if (result.error === 'sold_out') return renderEventPage(reply, event, user, { code: 409, error: MSG_SOLD_OUT });
    return renderEventPage(reply, event, user, { code: 422, error: MSG_INVALID_CARD });
  });

  // Meus ingressos (R09): só os do participante logado, mais recentes primeiro.
  app.get('/my-tickets', { preHandler: requireParticipant }, async (req, reply) => {
    const user = (await currentUser(req))!;
    const tickets = await listTicketsForUser(user.id);
    const nova = (req.query as Record<string, unknown>).nova;
    const newTicket = typeof nova === 'string' ? (tickets.find((t) => t.code === nova) ?? null) : null;
    return reply.view('my-tickets.ejs', { ...viewHelpers, title: 'Meus ingressos', tickets, newTicket });
  });
}
