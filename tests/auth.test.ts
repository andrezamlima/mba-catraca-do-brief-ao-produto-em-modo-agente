import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { currentUser, requireOrganizer, requireParticipant } from '../src/auth/index.js';
import { query } from '../src/db.js';
import { seed, SEED_PASSWORD } from '../src/seed.js';
import { form, login, sessionCookie, signup, uniqueEmail } from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  await seed();
  app = await buildApp({
    register: async (a) => {
      // Rotas só de teste para exercitar os guards e currentUser.
      a.get('/org/ping', { preHandler: requireOrganizer }, async () => ({ pong: 'org' }));
      a.get('/test/participant', { preHandler: requireParticipant }, async () => ({ pong: 'participant' }));
      a.get('/test/me', async (req) => ({ user: await currentUser(req) }));
    },
  });
});

afterAll(async () => {
  await app.close();
});

describe('health', () => {
  it('GET /health → 200 {"ok":true}', async () => {
    const res = await app.inject('/health');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });
});

describe('login', () => {
  it('GET /login → 200 com formulário', async () => {
    const res = await app.inject('/login');
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('name="email"');
    expect(res.body).toContain('name="password"');
  });

  it.each([
    ['orga@catraca.dev', '/org/events'],
    ['orgb@catraca.dev', '/org/events'],
    ['participante@catraca.dev', '/'],
  ])('login da seed %s → 302 %s com cookie sid httpOnly', async (email, location) => {
    const res = await app.inject({ method: 'POST', url: '/login', ...form({ email, password: SEED_PASSWORD }) });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(location);
    const sid = res.cookies.find((c) => c.name === 'sid');
    expect(sid?.httpOnly).toBe(true);
    expect(sid?.sameSite).toBe('Lax');
  });

  it('e-mail é aceito sem diferenciar maiúsculas', async () => {
    const cookie = await login(app, 'OrgA@Catraca.dev', SEED_PASSWORD);
    const me = await app.inject({ url: '/test/me', headers: { cookie } });
    expect(me.json().user).toMatchObject({ email: 'orga@catraca.dev', role: 'organizer', name: 'Organizador A' });
  });

  it('senha errada → página de login com erro e sem cookie', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/login',
      ...form({ email: 'orga@catraca.dev', password: 'errada' }),
    });
    expect(res.statusCode).toBe(401);
    expect(res.body).toContain('E-mail ou senha inválidos');
    expect(res.body).toContain('action="/login"');
    expect(sessionCookie(res)).toBeNull();
  });

  it('usuário inexistente → erro e sem cookie', async () => {
    const res = await app.inject({ method: 'POST', url: '/login', ...form({ email: uniqueEmail(), password: 'x12345' }) });
    expect(res.statusCode).toBe(401);
    expect(sessionCookie(res)).toBeNull();
  });

  it('respeita ?next= local e ignora next externo', async () => {
    const ok = await app.inject({
      method: 'POST',
      url: '/login',
      ...form({ email: 'orga@catraca.dev', password: SEED_PASSWORD, next: '/org/events/evt_123' }),
    });
    expect(ok.headers.location).toBe('/org/events/evt_123');
    const evil = await app.inject({
      method: 'POST',
      url: '/login',
      ...form({ email: 'orga@catraca.dev', password: SEED_PASSWORD, next: '//evil.example' }),
    });
    expect(evil.headers.location).toBe('/org/events');
  });

  it('cookie sid adulterado não autentica', async () => {
    const res = await app.inject({ url: '/test/me', headers: { cookie: 'sid=usr_forjado.assinaturafalsa' } });
    expect(res.json().user).toBeNull();
  });
});

describe('cadastro', () => {
  it('cadastra participante, já loga e redireciona para /', async () => {
    const email = uniqueEmail('Novo').replace('novo', 'NOVO');
    const { res, cookie } = await signup(app, 'Nova Pessoa', email);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/');
    expect(cookie).not.toBeNull();
    const me = await app.inject({ url: '/test/me', headers: { cookie: cookie! } });
    expect(me.json().user).toMatchObject({ name: 'Nova Pessoa', email: email.toLowerCase(), role: 'participant' });
    const { rows } = await query<{ email: string }>('SELECT email FROM users WHERE email = $1', [email.toLowerCase()]);
    expect(rows).toHaveLength(1);
  });

  it('e-mail duplicado → "E-mail já cadastrado"', async () => {
    const email = uniqueEmail('dup');
    const first = await signup(app, 'Primeira', email);
    expect(first.res.statusCode).toBe(302);
    const second = await signup(app, 'Segunda', email.toUpperCase());
    expect(second.res.statusCode).toBe(409);
    expect(second.res.body).toContain('E-mail já cadastrado');
    expect(second.cookie).toBeNull();
  });

  it('e-mail da seed não pode ser recadastrado', async () => {
    const { res } = await signup(app, 'Impostor', 'orga@catraca.dev');
    expect(res.body).toContain('E-mail já cadastrado');
  });

  it.each([
    [{ name: '', email: uniqueEmail(), password: 'segredo1' }, 'Informe o nome'],
    [{ name: 'X', email: 'sem-arroba', password: 'segredo1' }, 'E-mail inválido'],
    [{ name: 'X', email: uniqueEmail(), password: '12345' }, 'pelo menos 6 caracteres'],
  ])('rejeita dados inválidos %#', async (data, message) => {
    const res = await app.inject({ method: 'POST', url: '/signup', ...form(data) });
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain(message);
    expect(sessionCookie(res)).toBeNull();
  });

  it('participante cadastrado consegue entrar depois', async () => {
    const { email, password } = await signup(app);
    await expect(login(app, email, password)).resolves.toMatch(/^sid=/);
  });
});

describe('logout', () => {
  it('POST /logout limpa o cookie; página protegida volta a exigir login', async () => {
    const cookie = await login(app, 'orga@catraca.dev', SEED_PASSWORD);
    const before = await app.inject({ url: '/org/events', headers: { cookie } });
    expect(before.statusCode).toBe(200);

    const res = await app.inject({ method: 'POST', url: '/logout', headers: { cookie } });
    expect(res.statusCode).toBe(302);
    const cleared = res.cookies.find((c) => c.name === 'sid');
    expect(cleared?.value).toBe('');
    expect(cleared?.expires?.getTime()).toBeLessThanOrEqual(Date.now());

    // O navegador descarta o cookie; sem ele, a área do organizador volta para o login.
    const after = await app.inject({ url: '/org/events' });
    expect(after.statusCode).toBe(302);
    expect(after.headers.location).toMatch(/^\/login/);
  });
});

describe('guards (R13)', () => {
  it('visitante em /org/events → 302 /login?next=...', async () => {
    const res = await app.inject('/org/events');
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/login?next=%2Forg%2Fevents');
  });

  it('visitante em /org/ping (requireOrganizer) → 302 /login', async () => {
    const res = await app.inject('/org/ping');
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/login?next=%2Forg%2Fping');
  });

  it('participante em /org/events e /org/ping → 403 "Acesso restrito"', async () => {
    const cookie = await login(app, 'participante@catraca.dev', SEED_PASSWORD);
    for (const url of ['/org/events', '/org/ping']) {
      const res = await app.inject({ url, headers: { cookie } });
      expect(res.statusCode).toBe(403);
      expect(res.body).toContain('Acesso restrito');
    }
  });

  it('organizador passa em requireOrganizer', async () => {
    const cookie = await login(app, 'orgb@catraca.dev', SEED_PASSWORD);
    const res = await app.inject({ url: '/org/ping', headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ pong: 'org' });
  });

  it('requireParticipant: visitante → 302, organizador → 403, participante → 200', async () => {
    const anon = await app.inject('/test/participant');
    expect(anon.statusCode).toBe(302);
    expect(anon.headers.location).toBe('/login?next=%2Ftest%2Fparticipant');

    const org = await login(app, 'orga@catraca.dev', SEED_PASSWORD);
    expect((await app.inject({ url: '/test/participant', headers: { cookie: org } })).statusCode).toBe(403);

    const part = await login(app, 'participante@catraca.dev', SEED_PASSWORD);
    const ok = await app.inject({ url: '/test/participant', headers: { cookie: part } });
    expect(ok.statusCode).toBe(200);
  });
});

describe('layout', () => {
  it('visitante vê Vitrine, Entrar e Criar conta', async () => {
    const res = await app.inject('/');
    expect(res.statusCode).toBe(200);
    for (const s of ['Vitrine', 'href="/login"', 'href="/signup"']) expect(res.body).toContain(s);
    expect(res.body).not.toContain('action="/logout"');
  });

  it('participante vê Meus ingressos e Sair; organizador vê Meus eventos e Sair', async () => {
    const part = await login(app, 'participante@catraca.dev', SEED_PASSWORD);
    const p = await app.inject({ url: '/', headers: { cookie: part } });
    expect(p.body).toContain('Meus ingressos');
    expect(p.body).not.toContain('Meus eventos');
    expect(p.body).toContain('action="/logout"');

    const org = await login(app, 'orga@catraca.dev', SEED_PASSWORD);
    const o = await app.inject({ url: '/', headers: { cookie: org } });
    expect(o.body).toContain('Meus eventos');
    expect(o.body).not.toContain('Meus ingressos');
    expect(o.body).toContain('action="/logout"');
  });
});
