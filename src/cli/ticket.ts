// Diagnóstico F03: imprime o ingresso em JSON (null se não existe).
// Uso: node dist/cli/ticket.js <ticketId>
import { getTicket } from '../domain/tickets.js';
import { runCli } from './run.js';

await runCli('node dist/cli/ticket.js <ticketId>', 1, ([id]) => getTicket(id!));
