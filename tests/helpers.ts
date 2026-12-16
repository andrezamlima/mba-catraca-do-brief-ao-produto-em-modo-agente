import { randomUUID } from 'node:crypto';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { SESSION_COOKIE } from '../src/auth/index.js';

/** E-mail único por chamada (testes rodam em paralelo no mesmo banco). */
export function uniqueEmail(tag = 'user'): string {
  return `${tag}-${randomUUID().slice(0, 8)}@example.test`;
}

export function form(data: Record<string, string>): { payload: string; headers: Record<string, string> } {
  return {
    payload: new URLSearchParams(data).toString(),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
  };
}

/** Valor "sid=<assinado>" do Set-Cookie da resposta, ou null. */
export function sessionCookie(res: LightMyRequestResponse): string | null {
  const c = res.cookies.find((x) => x.name === SESSION_COOKIE);
  return c && c.value ? `${SESSION_COOKIE}=${c.value}` : null;
}

export async function login(app: FastifyInstance, email: string, password: string): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/login', ...form({ email, password }) });
  const cookie = sessionCookie(res);
  if (res.statusCode !== 302 || !cookie) throw new Error(`login falhou para ${email}: ${res.statusCode}`);
  return cookie;
}

export async function signup(app: FastifyInstance, name = 'Pessoa Teste', email = uniqueEmail(), password = 'segredo1') {
  const res = await app.inject({ method: 'POST', url: '/signup', ...form({ name, email, password }) });
  return { res, email, password, cookie: sessionCookie(res) };
}
