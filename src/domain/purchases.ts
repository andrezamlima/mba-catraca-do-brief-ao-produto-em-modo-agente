// F03 — compra de ingresso (esqueleto; implementação a seguir).
export type PurchaseInput = {
  eventId: string;
  buyerEmail: unknown;
  cardNumber: unknown;
  userId?: string;
  channel: 'web' | 'partner';
};

export type PurchaseResult =
  | { ok: true; ticket: { id: string; code: string; status: 'pending'; eventId: string } }
  | { ok: false; error: 'invalid_request' | 'event_not_available' | 'sold_out' };

export async function purchaseTicket(_input: PurchaseInput): Promise<PurchaseResult> {
  throw new Error('F03: não implementado');
}
