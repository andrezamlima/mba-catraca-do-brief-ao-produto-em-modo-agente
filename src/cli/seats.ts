// Diagnóstico F03: imprime seatStats do evento.
// Uso: node dist/cli/seats.js <eventId>
import { seatStats } from '../domain/tickets.js';
import { runCli } from './run.js';

await runCli('node dist/cli/seats.js <eventId>', 1, ([eventId]) => seatStats(eventId!));
