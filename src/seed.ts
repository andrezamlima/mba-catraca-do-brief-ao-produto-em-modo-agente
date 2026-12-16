import { query } from './db.js';
import { hashPassword } from './auth/users.js';
import { newId } from './ids.js';

export const SEED_PASSWORD = 'catraca123';

export const SEED_USERS = [
  { name: 'Organizador A', email: 'orga@catraca.dev', role: 'organizer' },
  { name: 'Organizador B', email: 'orgb@catraca.dev', role: 'organizer' },
  { name: 'Participante Seed', email: 'participante@catraca.dev', role: 'participant' },
] as const;

/** Idempotente: roda a cada boot; usuários existentes (por e-mail) ficam como estão. */
export async function seed(log: (msg: string) => void = () => {}): Promise<number> {
  const passwordHash = await hashPassword(SEED_PASSWORD);
  let inserted = 0;
  for (const u of SEED_USERS) {
    const res = await query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO NOTHING`,
      [newId('usr'), u.name, u.email, passwordHash, u.role],
    );
    inserted += res.rowCount ?? 0;
  }
  log(`seed: ${inserted} usuário(s) novo(s), ${SEED_USERS.length - inserted} já existia(m)`);
  return inserted;
}
