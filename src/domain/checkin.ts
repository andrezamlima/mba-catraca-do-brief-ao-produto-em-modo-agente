// F06 — check-in (R10). Esqueleto: implementação completa nos próximos commits.

/** Mensagens exatas de R10 (docs/BRIEF.md), na ordem de precedência. */
export const CHECKIN_MSG = {
  invalid: 'Ingresso inválido para este evento',
  eventCancelled: 'Evento cancelado',
  notConfirmed: 'Ingresso não confirmado',
  alreadyUsed: 'Ingresso já utilizado',
  ok: 'Entrada liberada',
} as const;

export type CheckinMessage = (typeof CHECKIN_MSG)[keyof typeof CHECKIN_MSG];
