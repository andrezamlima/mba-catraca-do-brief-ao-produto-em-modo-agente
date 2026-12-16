// F02 — domínio de eventos (esqueleto; implementação em andamento).
// Contrato em docs/features/F02-eventos/spec.md: consumido por F04/F05/F06/F07.

export type EventStatus = 'draft' | 'published' | 'cancelled';

export type EventRow = {
  id: string;
  organizerId: string;
  name: string;
  startsAt: Date;
  venue: string;
  capacity: number;
  priceCents: number;
  status: EventStatus;
  cancelledAt: Date | null;
};
