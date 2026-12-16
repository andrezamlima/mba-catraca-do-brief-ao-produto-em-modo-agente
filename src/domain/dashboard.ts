// F06 — painel do evento (R12). Conta todos os canais (web e partner).
import { pool, type Queryable } from '../db.js';
import { seatStats } from './tickets.js';

export type EventDashboard = {
  confirmed: number;
  pending: number;
  checkins: number;
  available: number;
  revenueCents: number;
  refunded: number;
};

/**
 * Números do painel. Recusados e cancelados não entram em nenhum número (só liberam vaga).
 * Receita: soma de `price_cents` de cada confirmado (preço vigente na compra, R03).
 * Vagas: `seatStats` (R05; 0 se o evento está cancelado).
 */
export async function eventDashboard(eventId: string, db: Queryable = pool): Promise<EventDashboard> {
  const { rows } = await db.query<Omit<EventDashboard, 'available'>>(
    `SELECT count(*) FILTER (WHERE status = 'confirmed')                     AS confirmed,
            count(*) FILTER (WHERE status = 'pending')                       AS pending,
            count(*) FILTER (WHERE status = 'confirmed' AND checked_in)      AS checkins,
            coalesce(sum(price_cents) FILTER (WHERE status = 'confirmed'), 0) AS "revenueCents",
            count(*) FILTER (WHERE status = 'refunded')                      AS refunded
       FROM tickets WHERE event_id = $1`,
    [eventId],
  );
  const r = rows[0]!;
  const { available } = await seatStats(eventId, db);
  return {
    confirmed: r.confirmed,
    pending: r.pending,
    checkins: r.checkins,
    available,
    revenueCents: Number(r.revenueCents),
    refunded: r.refunded,
  };
}
