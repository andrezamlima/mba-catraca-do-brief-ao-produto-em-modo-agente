import type { FastifyInstance } from 'fastify';

// F04 — Vitrine & Meus ingressos. Substitui a página '/' provisória da F01.
export async function publicRoutes(app: FastifyInstance): Promise<void> {
  app.get('/', async (_req, reply) => reply.view('index.ejs', { title: 'Vitrine', events: [] }));
}
