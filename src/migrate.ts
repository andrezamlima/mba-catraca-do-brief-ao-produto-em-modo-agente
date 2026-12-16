import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { query, withTx } from './db.js';

// Funciona tanto de src/ (tsx/vitest) quanto de dist/ (runtime): ambos ficam a um nível da raiz.
export const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));

// Chave fixa de advisory lock: impede duas instâncias migrando ao mesmo tempo.
const MIGRATION_LOCK_KEY = 4_281_337;

/** Aplica migrations/NNN_*.sql ainda não aplicadas, em ordem, cada uma em sua transação. */
export async function migrate(log: (msg: string) => void = () => {}): Promise<string[]> {
  await query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();
  const applied: string[] = [];
  for (const file of files) {
    const sql = await readFile(MIGRATIONS_DIR + file, 'utf8');
    const didApply = await withTx(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);
      const done = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [file]);
      if (done.rowCount) return false;
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      return true;
    });
    if (didApply) {
      applied.push(file);
      log(`migration aplicada: ${file}`);
    }
  }
  return applied;
}
