import fastifyCookie from '@fastify/cookie';
import fastifyFormbody from '@fastify/formbody';
import fastifyView from '@fastify/view';
import ejs from 'ejs';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { fileURLToPath } from 'node:url';
import { authRoutes, currentUser } from './auth/index.js';
import { config } from './config.js';
import { orgRoutes } from './routes/org.js';
import { partnerRoutes } from './routes/partner.js';
import { publicRoutes } from './routes/public.js';

// Funciona de src/ (testes) e de dist/ (runtime): as views ficam em <raiz>/src/views.
export const VIEWS_DIR = fileURLToPath(new URL('../src/views/', import.meta.url));

export type BuildAppOptions = {
  logger?: FastifyServerOptions['logger'];
  /** Hook para testes registrarem rotas extras antes do ready(). */
  register?: (app: FastifyInstance) => Promise<void> | void;
};

export async function buildApp(opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false, trustProxy: true });

  await app.register(fastifyCookie, { secret: config.COOKIE_SECRET });
  await app.register(fastifyFormbody);
  await app.register(fastifyView, {
    engine: { ejs },
    root: VIEWS_DIR,
    layout: 'layout.ejs',
    defaultContext: { title: '', currentUser: null },
  });

  // Disponibiliza o usuário logado para o layout (navegação) em toda página.
  app.addHook('preHandler', async (req, reply) => {
    reply.locals = { ...reply.locals, currentUser: await currentUser(req) };
  });

  app.get('/health', { logLevel: 'warn' }, async () => ({ ok: true }));

  await app.register(authRoutes);

  // Uma linha por feature: cada uma registra suas rotas no próprio arquivo de src/routes/.
  await app.register(publicRoutes); // F01 provisória → F04 (vitrine, Meus ingressos)
  await app.register(orgRoutes); // F01 provisória → F02 (gestão), F06 (check-in/painel), F07 (cancelamento)
  await app.register(partnerRoutes); // F05 (API de parceiros)

  app.setNotFoundHandler(async (req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'not_found' });
    return reply.code(404).view('error.ejs', { title: 'Página não encontrada', message: 'Página não encontrada' });
  });

  if (opts.register) await opts.register(app);
  await app.ready();
  return app;
}
