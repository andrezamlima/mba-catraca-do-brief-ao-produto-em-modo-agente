import type { FastifyReply, FastifyRequest } from 'fastify';
import { findUserById, type CurrentUser } from './users.js';

/** Cookie assinado com o id do usuário. Sem tabela de sessão (decisão da spec F01). */
export const SESSION_COOKIE = 'sid';

const COOKIE_OPTIONS = { path: '/', httpOnly: true, sameSite: 'lax', signed: true } as const;

const cache = new WeakMap<FastifyRequest, Promise<CurrentUser | null>>();

async function loadUser(req: FastifyRequest): Promise<CurrentUser | null> {
  const raw = req.cookies[SESSION_COOKIE];
  if (!raw) return null;
  const unsigned = req.unsignCookie(raw);
  if (!unsigned.valid || !unsigned.value) return null;
  return findUserById(unsigned.value);
}

/** Usuário logado na requisição (memoizado por requisição), ou null. */
export function currentUser(req: FastifyRequest): Promise<CurrentUser | null> {
  let pending = cache.get(req);
  if (!pending) {
    pending = loadUser(req);
    cache.set(req, pending);
  }
  return pending;
}

export function startSession(reply: FastifyReply, userId: string): void {
  reply.setCookie(SESSION_COOKIE, userId, COOKIE_OPTIONS);
}

export function endSession(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}
