// Utilitário dos CLIs de diagnóstico: imprime o resultado em JSON e fecha o pool.
import { closePool } from '../db.js';

export async function runCli(usage: string, argc: number, fn: (args: string[]) => Promise<unknown>): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length < argc) {
    console.error(`uso: ${usage}`);
    process.exitCode = 2;
    return;
  }
  try {
    console.log(JSON.stringify(await fn(args)));
  } catch (err) {
    console.error(JSON.stringify({ error: (err as Error).message }));
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
