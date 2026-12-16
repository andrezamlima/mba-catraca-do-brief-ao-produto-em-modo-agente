import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';

// F05 — API de parceiros (/api/partner). Esqueleto: autenticação por X-Api-Key.
function validKey(header: unknown): boolean {
  if (typeof header !== 'string') return false;
  const a = Buffer.from(header);
  const b = Buffer.from(config.PARTNER_API_KEY);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function partnerApi(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!validKey(req.headers['x-api-key'])) return reply.code(401).send({ error: 'unauthorized' });
  });
}

export async function partnerRoutes(app: FastifyInstance): Promise<void> {
  await app.register(partnerApi, { prefix: '/api/partner' });
}
