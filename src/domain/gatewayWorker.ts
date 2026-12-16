// F03 — worker que aplica as respostas do gateway quando vencem.
// As tentativas ficam no banco (payment_attempts), então um restart só retoma o processamento.
import { withTx } from '../db.js';

export const WORKER_INTERVAL_MS = 250;
const BATCH = 100;

/**
 * Processa as tentativas vencidas. A transição só vale para ingresso ainda `pending`
 * (R08/R11): resposta que chega depois de um cancelamento/estorno não muda nada.
 * Retorna quantas tentativas foram processadas.
 */
export async function processDueAttempts(): Promise<number> {
  return withTx(async (client) => {
    const { rows } = await client.query<{ ticket_id: string; outcome: 'approved' | 'declined' }>(
      `SELECT ticket_id, outcome FROM payment_attempts
        WHERE processed_at IS NULL AND due_at <= now()
        ORDER BY due_at
        LIMIT ${BATCH}
        FOR UPDATE SKIP LOCKED`,
    );
    // Aplica em ordem de ticket_id: mesma ordem de locks do cancelamento (F07), sem deadlock.
    rows.sort((x, y) => (x.ticket_id < y.ticket_id ? -1 : x.ticket_id > y.ticket_id ? 1 : 0));
    for (const a of rows) {
      await client.query(
        `UPDATE tickets SET status = $2, updated_at = now() WHERE id = $1 AND status = 'pending'`,
        [a.ticket_id, a.outcome === 'approved' ? 'confirmed' : 'declined'],
      );
      await client.query('UPDATE payment_attempts SET processed_at = now() WHERE ticket_id = $1', [a.ticket_id]);
    }
    return rows.length;
  });
}

/** Roda `processDueAttempts` a cada 250 ms, sem sobreposição. Retorna a função que para o worker. */
export function startGatewayWorker(log: (msg: string) => void = console.log): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    processDueAttempts()
      .catch((err) => log(`gateway worker: erro ${(err as Error).message}`))
      .finally(() => {
        running = false;
      });
  }, WORKER_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
