// Diagnóstico F03: compra como "outro canal" (channel='web', sem user_id) e imprime o PurchaseResult.
// Uso: node dist/cli/purchase.js <eventId> <email> <card>
import { purchaseTicket } from '../domain/purchases.js';
import { runCli } from './run.js';

await runCli('node dist/cli/purchase.js <eventId> <email> <card>', 3, ([eventId, buyerEmail, cardNumber]) =>
  purchaseTicket({ eventId: eventId!, buyerEmail, cardNumber, channel: 'web' }),
);
