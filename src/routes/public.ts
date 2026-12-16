import type { FastifyInstance } from 'fastify';

// Rotas públicas (vitrine). F01 deixa só a página inicial provisória; F04 implementa a vitrine aqui.
export async function publicRoutes(app: FastifyInstance): Promise<void> {
  app.get('/', async (_req, reply) => reply.view('home.ejs', { title: 'Vitrine' }));
}
