// F02 — domínio de eventos. Contrato em docs/features/F02-eventos/spec.md (consumido por F04/F05/F06/F07).
// Regras: R01 (validação), R02 (rascunho → publicado), R03 (lotação ≥ ocupadas), R13 (isolamento por organizador).
import { pool, withTx, type Queryable } from '../db.js';
import { newId } from '../ids.js';
import { parseLocalDateTime, parsePriceToCents } from './format.js';

export {
  formatBRL,
  formatDateTimeBR,
  formatLocalDateTimeInput,
  formatPriceInput,
  formatStartsAtIso,
  parseLocalDateTime,
  parsePriceToCents,
} from './format.js';

export type EventStatus = 'draft' | 'published' | 'cancelled';

export type EventRow = {
  id: string;
  organizerId: string;
  name: string;
  startsAt: Date;
  venue: string;
  capacity: number;
  priceCents: number;
  status: EventStatus;
  cancelledAt: Date | null;
};

export const STATUS_LABEL: Record<EventStatus, string> = {
  draft: 'Rascunho',
  published: 'Publicado',
  cancelled: 'Cancelado',
};

/** Dados do formulário de evento, como digitados (strings do form). */
export type EventInput = {
  name?: unknown;
  startsAt?: unknown;
  venue?: unknown;
  capacity?: unknown;
  price?: unknown;
};

export type EventField = 'name' | 'startsAt' | 'venue' | 'capacity' | 'price';

type ValidEvent = { name: string; startsAt: Date; venue: string; capacity: number; priceCents: number };

export const MAX_TEXT_LENGTH = 200;
export const MAX_CAPACITY = 1_000_000;

/** Dados inválidos (HTTP 422). `errors` tem uma mensagem por campo. */
export class EventValidationError extends Error {
  constructor(public readonly errors: Partial<Record<EventField, string>>) {
    super(Object.values(errors).join('; '));
    this.name = 'EventValidationError';
  }
}

/** Evento inexistente ou de outro organizador (HTTP 404 genérico, R13). */
export class EventNotFoundError extends Error {
  constructor() {
    super('Evento não encontrado');
    this.name = 'EventNotFoundError';
  }
}

/** Operação não permitida no status atual do evento (HTTP 409). */
export class EventConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EventConflictError';
  }
}

export const MSG_CANCELLED_EDIT = 'Evento cancelado não pode ser editado';
export const MSG_PUBLISH_ONLY_DRAFT = 'Só eventos em rascunho podem ser publicados';
export const occupiedSeatsMessage = (n: number) => `A lotação não pode ser menor que as vagas ocupadas (${n})`;

function text(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

/** Valida o formulário (R01). `now` é parâmetro para testes. Lança EventValidationError. */
export function validateEventInput(input: EventInput, now: Date = new Date()): ValidEvent {
  const errors: Partial<Record<EventField, string>> = {};

  const name = text(input.name);
  if (!name) errors.name = 'Informe o nome do evento';
  else if (name.length > MAX_TEXT_LENGTH) errors.name = `O nome deve ter no máximo ${MAX_TEXT_LENGTH} caracteres`;

  const startsAt = parseLocalDateTime(input.startsAt);
  if (!startsAt) errors.startsAt = 'Informe a data e hora de início';
  else if (startsAt.getTime() <= now.getTime()) errors.startsAt = 'A data de início precisa estar no futuro';

  const venue = text(input.venue);
  if (!venue) errors.venue = 'Informe o local';
  else if (venue.length > MAX_TEXT_LENGTH) errors.venue = `O local deve ter no máximo ${MAX_TEXT_LENGTH} caracteres`;

  const capRaw = text(typeof input.capacity === 'number' ? String(input.capacity) : input.capacity);
  const capacity = /^\d+$/.test(capRaw) ? Number(capRaw) : NaN;
  if (!Number.isInteger(capacity) || capacity < 1) errors.capacity = 'A lotação deve ser um número inteiro maior ou igual a 1';
  else if (capacity > MAX_CAPACITY) errors.capacity = `A lotação deve ser no máximo ${MAX_CAPACITY}`;

  const priceCents = parsePriceToCents(input.price);
  if (priceCents === null) errors.price = 'O preço deve ser um valor em reais maior que zero (ex.: 100,00)';

  if (Object.keys(errors).length > 0) throw new EventValidationError(errors);
  return { name, startsAt: startsAt!, venue, capacity, priceCents: priceCents! };
}

type DbEvent = {
  id: string;
  organizer_id: string;
  name: string;
  starts_at: Date;
  venue: string;
  capacity: number;
  price_cents: number;
  status: EventStatus;
  cancelled_at: Date | null;
};

const COLUMNS = 'id, organizer_id, name, starts_at, venue, capacity, price_cents, status, cancelled_at';

function toRow(r: DbEvent): EventRow {
  return {
    id: r.id,
    organizerId: r.organizer_id,
    name: r.name,
    startsAt: r.starts_at,
    venue: r.venue,
    capacity: r.capacity,
    priceCents: r.price_cents,
    status: r.status,
    cancelledAt: r.cancelled_at,
  };
}

/** Eventos à venda (R02): só `published`, ordenados por data de início. */
export async function listOnSaleEvents(db: Queryable = pool): Promise<EventRow[]> {
  const { rows } = await db.query<DbEvent>(
    `SELECT ${COLUMNS} FROM events WHERE status = 'published' ORDER BY starts_at, id`,
  );
  return rows.map(toRow);
}

/** Evento à venda pelo id; null se rascunho, cancelado ou inexistente. */
export async function getOnSaleEvent(id: string, db: Queryable = pool): Promise<EventRow | null> {
  const { rows } = await db.query<DbEvent>(`SELECT ${COLUMNS} FROM events WHERE id = $1 AND status = 'published'`, [id]);
  return rows[0] ? toRow(rows[0]) : null;
}

/** Única porta de acesso da área /org (R13): null se inexistente ou de outro organizador. */
export async function getOwnedEvent(id: string, organizerId: string, db: Queryable = pool): Promise<EventRow | null> {
  const { rows } = await db.query<DbEvent>(`SELECT ${COLUMNS} FROM events WHERE id = $1 AND organizer_id = $2`, [
    id,
    organizerId,
  ]);
  return rows[0] ? toRow(rows[0]) : null;
}

/** Eventos do organizador, por data de início. */
export async function listOwnedEvents(organizerId: string, db: Queryable = pool): Promise<EventRow[]> {
  const { rows } = await db.query<DbEvent>(
    `SELECT ${COLUMNS} FROM events WHERE organizer_id = $1 ORDER BY starts_at, id`,
    [organizerId],
  );
  return rows.map(toRow);
}

/** Cria o evento como rascunho (R01, R02). Lança EventValidationError. */
export async function createEvent(organizerId: string, input: EventInput): Promise<EventRow> {
  const v = validateEventInput(input);
  const { rows } = await pool.query<DbEvent>(
    `INSERT INTO events (id, organizer_id, name, starts_at, venue, capacity, price_cents, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')
     RETURNING ${COLUMNS}`,
    [newId('evt'), organizerId, v.name, v.startsAt, v.venue, v.capacity, v.priceCents],
  );
  return toRow(rows[0]!);
}

/**
 * Edita o evento (R01, R03). Trava a linha do evento (mesmo lock da compra) e rejeita
 * lotação menor que as vagas ocupadas (`pending` + `confirmed`).
 * Lança EventNotFoundError, EventConflictError (cancelado) ou EventValidationError.
 */
export async function updateEvent(id: string, organizerId: string, input: EventInput): Promise<EventRow> {
  return withTx(async (client) => {
    const { rows } = await client.query<DbEvent>(
      `SELECT ${COLUMNS} FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE`,
      [id, organizerId],
    );
    const current = rows[0];
    if (!current) throw new EventNotFoundError();
    if (current.status === 'cancelled') throw new EventConflictError(MSG_CANCELLED_EDIT);

    const v = validateEventInput(input);
    const occupied = await countOccupiedSeats(id, client);
    if (v.capacity < occupied) throw new EventValidationError({ capacity: occupiedSeatsMessage(occupied) });

    const updated = await client.query<DbEvent>(
      `UPDATE events
          SET name = $3, starts_at = $4, venue = $5, capacity = $6, price_cents = $7, updated_at = now()
        WHERE id = $1 AND organizer_id = $2
        RETURNING ${COLUMNS}`,
      [id, organizerId, v.name, v.startsAt, v.venue, v.capacity, v.priceCents],
    );
    return toRow(updated.rows[0]!);
  });
}

/** Publica um rascunho (R02). Lança EventNotFoundError ou EventConflictError (não é rascunho). */
export async function publishEvent(id: string, organizerId: string): Promise<EventRow> {
  return withTx(async (client) => {
    const { rows } = await client.query<DbEvent>(
      `SELECT ${COLUMNS} FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE`,
      [id, organizerId],
    );
    const current = rows[0];
    if (!current) throw new EventNotFoundError();
    if (current.status !== 'draft') throw new EventConflictError(MSG_PUBLISH_ONLY_DRAFT);
    const updated = await client.query<DbEvent>(
      `UPDATE events SET status = 'published', updated_at = now() WHERE id = $1 RETURNING ${COLUMNS}`,
      [id],
    );
    return toRow(updated.rows[0]!);
  });
}

/** Vagas ocupadas (R05): ingressos `pending` + `confirmed`. */
export async function countOccupiedSeats(eventId: string, db: Queryable = pool): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*) AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
    [eventId],
  );
  return rows[0]!.n;
}
