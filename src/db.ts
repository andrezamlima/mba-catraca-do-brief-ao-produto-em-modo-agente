import pg from 'pg';
import { config } from './config.js';

// timestamptz → Date (padrão do pg); int8/count(*) → number.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));

export const pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 20 });

/** Algo que executa SQL: o pool ou um client dentro de transação. */
export type Queryable = Pick<pg.PoolClient, 'query'>;
export type TxClient = pg.PoolClient;

/** Executa uma consulta fora de transação (pool). */
export function query<R extends pg.QueryResultRow = pg.QueryResultRow>(
  sql: string,
  params: unknown[] = [],
): Promise<pg.QueryResult<R>> {
  return pool.query<R>(sql, params);
}

/**
 * Roda `fn` dentro de BEGIN/COMMIT num client dedicado; qualquer exceção faz ROLLBACK
 * e é relançada. Use para tudo que lê/altera lotação ou status do evento
 * (com `SELECT ... FOR UPDATE` na linha do evento).
 */
export async function withTx<T>(fn: (client: TxClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // conexão quebrada: o erro original é o que importa
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  await pool.end();
}
