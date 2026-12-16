import bcrypt from 'bcryptjs';
import { pool, query, type Queryable } from '../db.js';
import { newId } from '../ids.js';

export type Role = 'participant' | 'organizer';

export type CurrentUser = { id: string; name: string; email: string; role: Role };

type UserRow = CurrentUser & { password_hash: string };

const BCRYPT_ROUNDS = 10;
export const MIN_PASSWORD_LENGTH = 6;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Formato de e-mail aceito no cadastro (e reutilizável por outras features). */
export function isValidEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && EMAIL_RE.test(value);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function findUserById(id: string, db: Queryable = pool): Promise<CurrentUser | null> {
  const { rows } = await db.query<CurrentUser>('SELECT id, name, email, role FROM users WHERE id = $1', [id]);
  return rows[0] ?? null;
}

/** Retorna o usuário se e-mail e senha conferem; senão null. */
export async function verifyCredentials(email: string, password: string): Promise<CurrentUser | null> {
  const { rows } = await query<UserRow>(
    'SELECT id, name, email, role, password_hash FROM users WHERE email = $1',
    [normalizeEmail(email)],
  );
  const row = rows[0];
  if (!row || !(await bcrypt.compare(password, row.password_hash))) return null;
  return { id: row.id, name: row.name, email: row.email, role: row.role };
}

export class EmailTakenError extends Error {
  constructor() {
    super('E-mail já cadastrado');
  }
}

/** Cria um participante. Lança EmailTakenError se o e-mail já existe. */
export async function createParticipant(input: { name: string; email: string; password: string }): Promise<CurrentUser> {
  const user: CurrentUser = {
    id: newId('usr'),
    name: input.name.trim(),
    email: normalizeEmail(input.email),
    role: 'participant',
  };
  const passwordHash = await hashPassword(input.password);
  try {
    await query('INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5)', [
      user.id,
      user.name,
      user.email,
      passwordHash,
      user.role,
    ]);
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw new EmailTakenError();
    throw err;
  }
  return user;
}
