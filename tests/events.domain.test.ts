import { beforeAll, describe, expect, it } from 'vitest';
import { pool, query } from '../src/db.js';
import {
  createEvent,
  EventConflictError,
  EventNotFoundError,
  EventValidationError,
  getOnSaleEvent,
  getOwnedEvent,
  listOnSaleEvents,
  listOwnedEvents,
  publishEvent,
  updateEvent,
  validateEventInput,
} from '../src/domain/events.js';
import { formatLocalDateTimeInput } from '../src/domain/format.js';
import { newId, newTicketCode } from '../src/ids.js';
import { uniqueEmail } from './helpers.js';

const future = (days = 30) => formatLocalDateTimeInput(new Date(Date.now() + days * 86_400_000));

async function newOrganizer(): Promise<string> {
  const id = newId('usr');
  await query(`INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, 'Org', $2, 'x', 'organizer')`, [
    id,
    uniqueEmail('org'),
  ]);
  return id;
}

const input = (over: Record<string, string> = {}) => ({
  name: 'Show',
  startsAt: future(),
  venue: 'Teatro',
  capacity: '10',
  price: '100,00',
  ...over,
});

let orgA: string;
let orgB: string;

beforeAll(async () => {
  orgA = await newOrganizer();
  orgB = await newOrganizer();
});

describe('validateEventInput (R01)', () => {
  it('normaliza e converte', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const v = validateEventInput(
      { name: '  Show  ', startsAt: '2026-12-05T21:00', venue: ' Teatro ', capacity: '2', price: '1.234,56' },
      now,
    );
    expect(v).toEqual({
      name: 'Show',
      startsAt: new Date('2026-12-06T00:00:00Z'),
      venue: 'Teatro',
      capacity: 2,
      priceCents: 123456,
    });
  });

  it('acumula um erro por campo', () => {
    try {
      validateEventInput({ name: ' ', startsAt: '2020-01-01T10:00', venue: 'x'.repeat(201), capacity: '1.5', price: '0' });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(EventValidationError);
      expect(Object.keys((err as EventValidationError).errors).sort()).toEqual([
        'capacity',
        'name',
        'price',
        'startsAt',
        'venue',
      ]);
      expect((err as EventValidationError).errors.startsAt).toBe('A data de início precisa estar no futuro');
    }
  });
});

describe('consultas de vitrine (F02-AC07, R02)', () => {
  it('listOnSaleEvents só retorna published, por data; getOnSaleEvent null para draft/cancelled/inexistente', async () => {
    const draft = await createEvent(orgA, input({ name: 'Rascunho', startsAt: future(10) }));
    const late = await createEvent(orgA, input({ name: 'Publicado tarde', startsAt: future(20) }));
    const early = await createEvent(orgB, input({ name: 'Publicado cedo', startsAt: future(5) }));
    const cancelled = await createEvent(orgA, input({ name: 'Cancelado' }));
    await publishEvent(late.id, orgA);
    await publishEvent(early.id, orgB);
    await publishEvent(cancelled.id, orgA);
    await query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [cancelled.id]);

    const onSale = await listOnSaleEvents();
    expect(onSale.every((e) => e.status === 'published')).toBe(true);
    const ids = onSale.map((e) => e.id);
    expect(ids).not.toContain(draft.id);
    expect(ids).not.toContain(cancelled.id);
    expect(ids.indexOf(early.id)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(early.id)).toBeLessThan(ids.indexOf(late.id));

    expect(await getOnSaleEvent(draft.id)).toBeNull();
    expect(await getOnSaleEvent(cancelled.id)).toBeNull();
    expect(await getOnSaleEvent('evt_naoexiste')).toBeNull();
    expect(await getOnSaleEvent(late.id)).toMatchObject({
      id: late.id,
      organizerId: orgA,
      name: 'Publicado tarde',
      venue: 'Teatro',
      capacity: 10,
      priceCents: 10000,
      status: 'published',
      cancelledAt: null,
    });
    expect((await getOnSaleEvent(late.id))!.startsAt).toBeInstanceOf(Date);
  });
});

describe('isolamento (R13)', () => {
  it('getOwnedEvent/listOwnedEvents só enxergam o próprio organizador', async () => {
    const e = await createEvent(orgA, input({ name: 'Só do A' }));
    expect(await getOwnedEvent(e.id, orgA)).toMatchObject({ id: e.id, status: 'draft' });
    expect(await getOwnedEvent(e.id, orgB)).toBeNull();
    expect((await listOwnedEvents(orgA)).map((x) => x.id)).toContain(e.id);
    expect((await listOwnedEvents(orgB)).map((x) => x.id)).not.toContain(e.id);
    await expect(updateEvent(e.id, orgB, input())).rejects.toBeInstanceOf(EventNotFoundError);
    await expect(publishEvent(e.id, orgB)).rejects.toBeInstanceOf(EventNotFoundError);
    expect((await getOwnedEvent(e.id, orgA))!.status).toBe('draft');
  });
});

describe('publicação e edição', () => {
  it('publishEvent só aceita draft', async () => {
    const e = await createEvent(orgA, input());
    await publishEvent(e.id, orgA);
    await expect(publishEvent(e.id, orgA)).rejects.toBeInstanceOf(EventConflictError);
    await query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [e.id]);
    await expect(publishEvent(e.id, orgA)).rejects.toBeInstanceOf(EventConflictError);
  });

  it('edição de cancelado → EventConflictError', async () => {
    const e = await createEvent(orgA, input());
    await query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [e.id]);
    await expect(updateEvent(e.id, orgA, input({ capacity: '20' }))).rejects.toThrow('Evento cancelado não pode ser editado');
  });
});

describe('lock da linha do evento (F02-AC08, R03)', () => {
  it('edição espera a transação que trava o evento e enxerga o ingresso criado nela', async () => {
    const e = await createEvent(orgA, input({ capacity: '3' }));
    const tx = await pool.connect();
    try {
      // Simula a compra da F03: trava o evento e ocupa 3 vagas na mesma transação.
      await tx.query('BEGIN');
      await tx.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [e.id]);
      for (let i = 0; i < 3; i++) {
        await tx.query(
          `INSERT INTO tickets (id, event_id, buyer_email, code, status, price_cents, channel)
           VALUES ($1, $2, 'x@example.test', $3, 'pending', 10000, 'web')`,
          [newId('tkt'), e.id, newTicketCode()],
        );
      }
      let settled = false;
      const edit = updateEvent(e.id, orgA, input({ capacity: '2' })).finally(() => {
        settled = true;
      });
      edit.catch(() => {});
      await new Promise((r) => setTimeout(r, 200));
      expect(settled).toBe(false); // bloqueada no FOR UPDATE
      await tx.query('COMMIT');
      await expect(edit).rejects.toThrow('A lotação não pode ser menor que as vagas ocupadas (3)');
    } finally {
      tx.release();
    }
    expect((await getOwnedEvent(e.id, orgA))!.capacity).toBe(3);
  });
});
