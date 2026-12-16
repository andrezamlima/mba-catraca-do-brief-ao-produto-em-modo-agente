import { describe, expect, it } from 'vitest';
import { query } from '../src/db.js';
import { purchaseTicket } from '../src/domain/purchases.js';
import { seatStats } from '../src/domain/tickets.js';
import { insertEvent } from './eventFixtures.js';

const ROUNDS = 10;
const BUYERS = 30;
const CAPACITY = 5;

describe('R07: lotação sob compras simultâneas', () => {
  it(`${ROUNDS} eventos novos × ${BUYERS} compras simultâneas, lotação ${CAPACITY}`, { timeout: 120_000 }, async () => {
    for (let round = 1; round <= ROUNDS; round++) {
      const eventId = await insertEvent({ capacity: CAPACITY });
      const results = await Promise.all(
        Array.from({ length: BUYERS }, (_, i) =>
          purchaseTicket({
            eventId,
            buyerEmail: `c${round}-${i}@x.com`,
            cardNumber: '4000000000000003', // aprovação lenta: todos seguem pending durante a rajada
            channel: 'partner',
          }),
        ),
      );
      const ok = results.filter((r) => r.ok).length;
      const soldOut = results.filter((r) => !r.ok && r.error === 'sold_out').length;
      expect({ round, ok, soldOut }).toEqual({ round, ok: CAPACITY, soldOut: BUYERS - CAPACITY });

      const { rows } = await query<{ n: number }>('SELECT count(*) AS n FROM tickets WHERE event_id = $1', [eventId]);
      expect(rows[0]!.n).toBe(CAPACITY);
      expect(await seatStats(eventId)).toEqual({ capacity: CAPACITY, occupied: CAPACITY, available: 0 });
    }
  });
});
