import 'fastify';

declare module 'fastify' {
  interface FastifyReply {
    /** Variáveis visíveis em todas as views (decorado por @fastify/view). */
    locals: Record<string, unknown>;
  }
}
