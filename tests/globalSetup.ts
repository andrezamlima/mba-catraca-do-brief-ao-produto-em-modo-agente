// Roda uma vez antes de todos os testes: zera o banco de testes e aplica as migrations.
// O banco é o Postgres próprio do docker-compose.test.yml (nunca o da app).
import { closePool, query } from '../src/db.js';
import { migrate } from '../src/migrate.js';

export async function setup(): Promise<void> {
  await query('DROP SCHEMA public CASCADE');
  await query('CREATE SCHEMA public');
  await migrate();
  await closePool();
}
