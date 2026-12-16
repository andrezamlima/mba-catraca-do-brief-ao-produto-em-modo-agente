import type { FastifyInstance } from 'fastify';
import { requireOrganizer } from '../auth/index.js';

// Área do organizador (/org/...). Toda rota registrada aqui passa por requireOrganizer (R13).
// F01 deixa /org/events provisória; F02/F06/F07 implementam a área aqui.
export async function orgRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireOrganizer);

  app.get('/org/events', async (_req, reply) => reply.view('org/events.ejs', { title: 'Meus eventos' }));
}
