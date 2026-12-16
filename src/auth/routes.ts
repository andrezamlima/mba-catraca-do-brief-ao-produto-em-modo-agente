import type { FastifyInstance, FastifyReply } from 'fastify';
import { currentUser, endSession, startSession } from './session.js';
import {
  createParticipant,
  EmailTakenError,
  isValidEmail,
  MIN_PASSWORD_LENGTH,
  verifyCredentials,
  type CurrentUser,
} from './users.js';

type Body = Record<string, unknown>;

function str(body: unknown, key: string): string {
  const v = (body as Body | undefined)?.[key];
  return typeof v === 'string' ? v : '';
}

/** Aceita só caminhos locais ("/x"), nunca "//host" ou URLs absolutas. */
export function safeNext(next: unknown): string | null {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
  return next;
}

export function homeFor(user: CurrentUser): string {
  return user.role === 'organizer' ? '/org/events' : '/';
}

function renderLogin(reply: FastifyReply, data: { error?: string; email?: string; next?: string | null }, code = 200) {
  return reply.code(code).view('login.ejs', { title: 'Entrar', error: null, email: '', next: null, ...data });
}

function renderSignup(reply: FastifyReply, data: { error?: string; name?: string; email?: string }, code = 200) {
  return reply.code(code).view('signup.ejs', { title: 'Criar conta', error: null, name: '', email: '', ...data });
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/login', async (req, reply) => {
    const next = safeNext((req.query as Body).next);
    const user = await currentUser(req);
    if (user) return reply.redirect(next ?? homeFor(user), 302);
    return renderLogin(reply, { next });
  });

  app.post('/login', async (req, reply) => {
    const email = str(req.body, 'email');
    const password = str(req.body, 'password');
    const next = safeNext(str(req.body, 'next'));
    const user = email && password ? await verifyCredentials(email, password) : null;
    if (!user) return renderLogin(reply, { error: 'E-mail ou senha inválidos', email, next }, 401);
    startSession(reply, user.id);
    return reply.redirect(next ?? homeFor(user), 302);
  });

  app.get('/signup', async (req, reply) => {
    const user = await currentUser(req);
    if (user) return reply.redirect(homeFor(user), 302);
    return renderSignup(reply, {});
  });

  app.post('/signup', async (req, reply) => {
    const name = str(req.body, 'name').trim();
    const email = str(req.body, 'email').trim();
    const password = str(req.body, 'password');
    const form = { name, email };
    if (!name) return renderSignup(reply, { ...form, error: 'Informe o nome' }, 400);
    if (!isValidEmail(email)) return renderSignup(reply, { ...form, error: 'E-mail inválido' }, 400);
    if (password.length < MIN_PASSWORD_LENGTH) {
      return renderSignup(reply, { ...form, error: `A senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres` }, 400);
    }
    try {
      const user = await createParticipant({ name, email, password });
      startSession(reply, user.id);
      return reply.redirect(homeFor(user), 302);
    } catch (err) {
      if (err instanceof EmailTakenError) return renderSignup(reply, { ...form, error: 'E-mail já cadastrado' }, 409);
      throw err;
    }
  });

  app.post('/logout', async (_req, reply) => {
    endSession(reply);
    return reply.redirect('/', 302);
  });
}
