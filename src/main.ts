import { buildApp } from './app.js';
import { config } from './config.js';
import { closePool } from './db.js';
import { startGatewayWorker } from './domain/gatewayWorker.js';
import { migrate } from './migrate.js';
import { seed } from './seed.js';

async function main(): Promise<void> {
  const log = (msg: string) => console.log(`[catraca] ${msg}`);
  await migrate(log);
  await seed(log);

  // F03: aplica as respostas do gateway (tentativas persistidas; um restart só retoma).
  const stopWorker = startGatewayWorker(log);

  const app = await buildApp({ logger: { level: 'info' } });
  await app.listen({ port: config.PORT, host: config.HOST });

  const shutdown = async (signal: string) => {
    log(`${signal} recebido, encerrando`);
    try {
      stopWorker();
      await app.close();
      await closePool();
    } finally {
      process.exit(0);
    }
  };
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[catraca] falha ao iniciar', err);
  process.exit(1);
});
