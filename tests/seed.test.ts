import { describe, expect, it } from 'vitest';
import { verifyCredentials } from '../src/auth/users.js';
import { query } from '../src/db.js';
import { seed, SEED_PASSWORD, SEED_USERS } from '../src/seed.js';

describe('seed', () => {
  it('é idempotente: rodar duas vezes mantém 3 usuários da seed', async () => {
    await seed();
    expect(await seed()).toBe(0);
    const { rows } = await query<{ n: number }>(`SELECT count(*) AS n FROM users WHERE email LIKE '%@catraca.dev'`);
    expect(rows[0]?.n).toBe(3);
  });

  it('cria A, B e o participante com a senha documentada e o papel certo', async () => {
    await seed();
    for (const u of SEED_USERS) {
      const user = await verifyCredentials(u.email, SEED_PASSWORD);
      expect(user).toMatchObject({ email: u.email, name: u.name, role: u.role });
    }
  });
});
