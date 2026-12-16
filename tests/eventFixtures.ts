// Fixtures de F03: cria organizador e evento direto no banco (F02 não está nesta branch).
import { query } from '../src/db.js';
import { newId } from '../src/ids.js';
import { uniqueEmail } from './helpers.js';

export async function insertOrganizer(): Promise<string> {
  const id = newId('usr');
  await query(`INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, 'Org', $2, 'h', 'organizer')`, [
    id,
    uniqueEmail('org'),
  ]);
  return id;
}

export async function insertEvent(
  opts: { capacity?: number; priceCents?: number; status?: 'draft' | 'published' | 'cancelled'; organizerId?: string } = {},
): Promise<string> {
  const id = newId('evt');
  const organizerId = opts.organizerId ?? (await insertOrganizer());
  await query(
    `INSERT INTO events (id, organizer_id, name, starts_at, venue, capacity, price_cents, status)
     VALUES ($1, $2, 'Evento F03', now() + interval '30 days', 'Bar', $3, $4, $5)`,
    [id, organizerId, opts.capacity ?? 5, opts.priceCents ?? 10000, opts.status ?? 'published'],
  );
  return id;
}

/** Faz o vencimento da tentativa de pagamento ser agora. */
export async function makeAttemptDue(ticketId: string): Promise<void> {
  await query(`UPDATE payment_attempts SET due_at = now() - interval '1 second' WHERE ticket_id = $1`, [ticketId]);
}
