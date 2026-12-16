import type { FastifyReply, FastifyRequest } from 'fastify';
import { currentUser } from './session.js';
import type { Role } from './users.js';

function loginRedirect(req: FastifyRequest, reply: FastifyReply): FastifyReply {
  return reply.redirect(`/login?next=${encodeURIComponent(req.url)}`, 302);
}

function forbidden(reply: FastifyReply): FastifyReply {
  return reply.code(403).view('error.ejs', { title: 'Acesso restrito', message: 'Acesso restrito' });
}

function requireRole(role: Role) {
  return async function guard(req: FastifyRequest, reply: FastifyReply): Promise<void> {
    const user = await currentUser(req);
    if (!user) {
      await loginRedirect(req, reply);
      return;
    }
    if (user.role !== role) {
      await forbidden(reply);
    }
  };
}

/** preHandler: visitante → 302 /login?next=...; participante → 403 "Acesso restrito". */
export const requireOrganizer = requireRole('organizer');

/** preHandler: visitante → 302 /login?next=...; organizador → 403 "Acesso restrito". */
export const requireParticipant = requireRole('participant');
