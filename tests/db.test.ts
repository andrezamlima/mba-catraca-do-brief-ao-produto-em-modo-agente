import { describe, expect, it } from 'vitest';
import { query, withTx } from '../src/db.js';
import { newId } from '../src/ids.js';
import { migrate } from '../src/migrate.js';
import { uniqueEmail } from './helpers.js';

async function insertUser(email = uniqueEmail('db')): Promise<string> {
  const id = newId('usr');
  await query(`INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, 'X', $2, 'h', 'organizer')`, [
    id,
    email,
  ]);
  return id;
}

describe('db', () => {
  it('withTx faz COMMIT quando a função termina', async () => {
    const email = uniqueEmail('commit');
    await withTx(async (c) => {
      await c.query(`INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, 'X', $2, 'h', 'participant')`, [
        newId('usr'),
        email,
      ]);
    });
    const { rowCount } = await query('SELECT 1 FROM users WHERE email = $1', [email]);
    expect(rowCount).toBe(1);
  });

  it('withTx faz ROLLBACK e relança quando a função lança', async () => {
    const email = uniqueEmail('rollback');
    await expect(
      withTx(async (c) => {
        await c.query(`INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, 'X', $2, 'h', 'participant')`, [
          newId('usr'),
          email,
        ]);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const { rowCount } = await query('SELECT 1 FROM users WHERE email = $1', [email]);
    expect(rowCount).toBe(0);
  });

  it('migrate é idempotente', async () => {
    expect(await migrate()).toEqual([]);
    const { rows } = await query<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name');
    expect(rows.map((r) => r.name)).toContain('001_init.sql');
  });

  it('schema aplica as constraints de events e tickets', async () => {
    const orgId = await insertUser();
    const evt = (capacity: number, price: number, status = 'draft') =>
      query(
        `INSERT INTO events (id, organizer_id, name, starts_at, venue, capacity, price_cents, status)
         VALUES ($1, $2, 'E', now() + interval '1 day', 'Local', $3, $4, $5)`,
        [newId('evt'), orgId, capacity, price, status],
      );
    await expect(evt(0, 100)).rejects.toMatchObject({ code: '23514' });
    await expect(evt(1, 0)).rejects.toMatchObject({ code: '23514' });
    await expect(evt(1, 100, 'archived')).rejects.toMatchObject({ code: '23514' });

    const eventId = newId('evt');
    await query(
      `INSERT INTO events (id, organizer_id, name, starts_at, venue, capacity, price_cents)
       VALUES ($1, $2, 'E', now() + interval '1 day', 'Local', 5, 1000)`,
      [eventId, orgId],
    );
    const { rows } = await query<{ status: string; cancelled_at: Date | null }>(
      'SELECT status, cancelled_at FROM events WHERE id = $1',
      [eventId],
    );
    expect(rows[0]).toEqual({ status: 'draft', cancelled_at: null });

    const tkt = (code: string, status = 'pending', channel = 'web') =>
      query(
        `INSERT INTO tickets (id, event_id, buyer_email, code, status, price_cents, channel)
         VALUES ($1, $2, 'b@example.test', $3, $4, 1000, $5)`,
        [newId('tkt'), eventId, code, status, channel],
      );
    const code = `T${newId('tkt').slice(-7).toUpperCase()}`;
    await tkt(code);
    await expect(tkt(code)).rejects.toMatchObject({ code: '23505' });
    await expect(tkt('AAAAAAA2', 'paid')).rejects.toMatchObject({ code: '23514' });
    await expect(tkt('AAAAAAA3', 'pending', 'phone')).rejects.toMatchObject({ code: '23514' });
  });

  it('e-mail de usuário é único e precisa estar em minúsculas', async () => {
    const email = uniqueEmail('uniq');
    await insertUser(email);
    await expect(insertUser(email)).rejects.toMatchObject({ code: '23505' });
    await expect(insertUser('MAIUSCULO@example.test')).rejects.toMatchObject({ code: '23514' });
  });
});
