// F03 — consultas de ingressos e de vagas, consumidas por F04 (vitrine), F05 (API),
// F06 (check-in/painel) e F07 (cancelamento).
import { pool, type Queryable } from '../db.js';

export type TicketStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';

/** Rótulo de cada status na interface (na API vai o valor). */
export const STATUS_LABEL: Record<TicketStatus, string> = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado',
};

/** Status que ocupam vaga (R05/R06): pendente e confirmado. */
export const OCCUPYING_STATUSES: readonly TicketStatus[] = ['pending', 'confirmed'];

export type TicketRow = {
  id: string;
  eventId: string;
  userId: string | null;
  buyerEmail: string;
  code: string;
  status: TicketStatus;
  checkedIn: boolean;
  checkedInAt: Date | null;
  priceCents: number;
  channel: 'web' | 'partner';
  createdAt: Date;
  updatedAt: Date;
};

export type SeatStats = { capacity: number; occupied: number; available: number };

const TICKET_COLUMNS = `t.id, t.event_id AS "eventId", t.user_id AS "userId", t.buyer_email AS "buyerEmail",
  t.code, t.status, t.checked_in AS "checkedIn", t.checked_in_at AS "checkedInAt",
  t.price_cents AS "priceCents", t.channel, t.created_at AS "createdAt", t.updated_at AS "updatedAt"`;

export async function getTicket(id: string, db: Queryable = pool): Promise<TicketRow | null> {
  const { rows } = await db.query<TicketRow>(`SELECT ${TICKET_COLUMNS} FROM tickets t WHERE t.id = $1`, [id]);
  return rows[0] ?? null;
}

/** Busca pelo código (case-insensitive, espaços ignorados). */
export async function getTicketByCode(code: string, db: Queryable = pool): Promise<TicketRow | null> {
  const normalized = String(code).trim().toUpperCase();
  if (normalized.length !== 8) return null;
  const { rows } = await db.query<TicketRow>(`SELECT ${TICKET_COLUMNS} FROM tickets t WHERE t.code = $1`, [normalized]);
  return rows[0] ?? null;
}

export type UserTicketRow = TicketRow & { eventName: string; eventStartsAt: Date };

/** Ingressos do participante (compras da vitrine), mais recentes primeiro. */
export async function listTicketsForUser(userId: string, db: Queryable = pool): Promise<UserTicketRow[]> {
  const { rows } = await db.query<UserTicketRow>(
    `SELECT ${TICKET_COLUMNS}, e.name AS "eventName", e.starts_at AS "eventStartsAt"
       FROM tickets t JOIN events e ON e.id = t.event_id
      WHERE t.user_id = $1
      ORDER BY t.created_at DESC, t.id`,
    [userId],
  );
  return rows;
}

/**
 * Lotação, vagas ocupadas (pendente + confirmado) e disponíveis do evento.
 * `available` é 0 se o evento está cancelado. Lança se o evento não existe.
 * Passe `client` para ler dentro de uma transação que já trava o evento.
 */
export async function seatStats(eventId: string, client: Queryable = pool): Promise<SeatStats> {
  const { rows } = await client.query<{ capacity: number; status: string; occupied: number }>(
    `SELECT e.capacity, e.status,
            (SELECT count(*) FROM tickets t WHERE t.event_id = e.id AND t.status IN ('pending', 'confirmed')) AS occupied
       FROM events e WHERE e.id = $1`,
    [eventId],
  );
  const row = rows[0];
  if (!row) throw new Error(`seatStats: evento inexistente: ${eventId}`);
  const available = row.status === 'cancelled' ? 0 : Math.max(0, row.capacity - row.occupied);
  return { capacity: row.capacity, occupied: row.occupied, available };
}
