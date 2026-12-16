import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { currentUser, requireOrganizer } from '../auth/index.js';
import { cancelEvent } from '../domain/cancel.js';
import { checkIn } from '../domain/checkin.js';
import { eventDashboard } from '../domain/dashboard.js';
import {
  createEvent,
  EventConflictError,
  EventNotFoundError,
  EventValidationError,
  formatBRL,
  formatDateTimeBR,
  formatLocalDateTimeInput,
  formatPriceInput,
  getOwnedEvent,
  listOwnedEvents,
  publishEvent,
  STATUS_LABEL,
  updateEvent,
  type EventField,
  type EventInput,
  type EventRow,
} from '../domain/events.js';

type IdParams = { Params: { id: string } };
type FormBody = Record<string, string | undefined>;
type FormValues = Record<EventField, string>;

/** Helpers de formatação disponíveis nas views da área /org (inclusive nos partials). */
const viewHelpers = { formatBRL, formatDateTimeBR, STATUS_LABEL };

function pickForm(body: unknown): FormValues & EventInput {
  const b = (body ?? {}) as FormBody;
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  return { name: s(b.name), startsAt: s(b.startsAt), venue: s(b.venue), capacity: s(b.capacity), price: s(b.price) };
}

function formFromEvent(e: EventRow): FormValues {
  return {
    name: e.name,
    startsAt: formatLocalDateTimeInput(e.startsAt),
    venue: e.venue,
    capacity: String(e.capacity),
    price: formatPriceInput(e.priceCents),
  };
}

/** Id do organizador logado (o preHandler requireOrganizer já garantiu que existe). */
async function organizerId(req: FastifyRequest): Promise<string> {
  const user = await currentUser(req);
  return user!.id;
}

/** 404 genérico (R13): mesma resposta para inexistente e de outro organizador, sem dados do evento. */
export function eventNotFound(reply: FastifyReply): FastifyReply {
  return reply.code(404).view('error.ejs', { title: 'Evento não encontrado', message: 'Evento não encontrado' });
}

export type ManagePageOptions = {
  /** HTTP status (padrão 200). */
  code?: number;
  /** Valores do formulário de edição (padrão: os do evento). */
  form?: FormValues;
  /** Erros por campo do formulário de edição. */
  errors?: Partial<Record<EventField, string>>;
  /** Mensagem de erro geral (ex.: 409). */
  error?: string;
  /** Mensagem de sucesso. */
  notice?: string;
  /** Variáveis extras para os partials (F06: check-in/painel; F07: cancelamento). */
  [extra: string]: unknown;
};

/**
 * Renderiza a página de gestão (R04). F06/F07 reutilizam para re-renderizar com o resultado
 * das suas ações, passando variáveis extras para os partials.
 * F06: assíncrona porque carrega o painel (R12), presente em toda renderização da página.
 * Variáveis dos partials de F06: `dashboard` (sempre) e `checkinResult` (só após um check-in).
 */
export async function renderManagePage(
  reply: FastifyReply,
  event: EventRow,
  opts: ManagePageOptions = {},
): Promise<FastifyReply> {
  const { code = 200, form, errors = {}, error = null, notice = null, ...extra } = opts;
  const dashboard = await eventDashboard(event.id);
  return reply.code(code).view('org/event.ejs', {
    ...viewHelpers,
    checkinResult: null,
    ...extra,
    dashboard,
    title: event.name,
    event,
    form: form ?? formFromEvent(event),
    errors,
    error,
    notice,
  });
}

// Área do organizador (/org/...). Toda rota registrada aqui passa por requireOrganizer (R13).
// Rotas de /org/events/:id/* (F06/F07) devem buscar o evento com getOwnedEvent e responder eventNotFound se nulo.
export async function orgRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireOrganizer);

  app.get('/org/events', async (req, reply) => {
    const events = await listOwnedEvents(await organizerId(req));
    return reply.view('org/events.ejs', { ...viewHelpers, title: 'Meus eventos', events });
  });

  app.get('/org/events/new', async (_req, reply) =>
    reply.view('org/new.ejs', {
      title: 'Novo evento',
      form: { name: '', startsAt: '', venue: '', capacity: '', price: '' },
      errors: {},
    }),
  );

  app.post('/org/events', async (req, reply) => {
    const form = pickForm(req.body);
    try {
      const event = await createEvent(await organizerId(req), form);
      return reply.redirect(`/org/events/${event.id}`, 302);
    } catch (err) {
      if (err instanceof EventValidationError) {
        return reply.code(422).view('org/new.ejs', { title: 'Novo evento', form, errors: err.errors });
      }
      throw err;
    }
  });

  app.get<IdParams>('/org/events/:id', async (req, reply) => {
    const event = await getOwnedEvent(req.params.id, await organizerId(req));
    if (!event) return eventNotFound(reply);
    return renderManagePage(reply, event);
  });

  app.post<IdParams>('/org/events/:id', async (req, reply) => {
    const orgId = await organizerId(req);
    const form = pickForm(req.body);
    try {
      const event = await updateEvent(req.params.id, orgId, form);
      return reply.redirect(`/org/events/${event.id}`, 302);
    } catch (err) {
      if (err instanceof EventNotFoundError) return eventNotFound(reply);
      const event = await getOwnedEvent(req.params.id, orgId);
      if (!event) return eventNotFound(reply);
      if (err instanceof EventValidationError) return renderManagePage(reply, event, { code: 422, form, errors: err.errors });
      if (err instanceof EventConflictError) return renderManagePage(reply, event, { code: 409, error: err.message });
      throw err;
    }
  });

  app.post<IdParams>('/org/events/:id/publish', async (req, reply) => {
    const orgId = await organizerId(req);
    try {
      const event = await publishEvent(req.params.id, orgId);
      return reply.redirect(`/org/events/${event.id}`, 302);
    } catch (err) {
      if (err instanceof EventNotFoundError) return eventNotFound(reply);
      if (err instanceof EventConflictError) {
        const event = await getOwnedEvent(req.params.id, orgId);
        if (!event) return eventNotFound(reply);
        return renderManagePage(reply, event, { code: 409, error: err.message });
      }
      throw err;
    }
  });

  // F06 — check-in (R10). Re-renderiza a página de gestão com a mensagem em #checkin-result.
  app.post<IdParams>('/org/events/:id/checkin', async (req, reply) => {
    const event = await getOwnedEvent(req.params.id, await organizerId(req));
    if (!event) return eventNotFound(reply);
    const checkinResult = await checkIn(event.id, (req.body as FormBody | undefined)?.code);
    // Relê o evento: o status pode ter mudado (cancelamento) entre a leitura e o check-in.
    const fresh = (await getOwnedEvent(event.id, event.organizerId)) ?? event;
    return renderManagePage(reply, fresh, { checkinResult });
  });

  // F07 — cancelamento (R11): só evento publicado, irreversível. 302 de volta para a gestão.
  app.post<IdParams>('/org/events/:id/cancel', async (req, reply) => {
    const orgId = await organizerId(req);
    try {
      await cancelEvent(req.params.id, orgId);
      return reply.redirect(`/org/events/${req.params.id}`, 302);
    } catch (err) {
      if (err instanceof EventNotFoundError) return eventNotFound(reply);
      if (err instanceof EventConflictError) {
        const event = await getOwnedEvent(req.params.id, orgId);
        if (!event) return eventNotFound(reply);
        return renderManagePage(reply, event, { code: 409, error: err.message });
      }
      throw err;
    }
  });
}
