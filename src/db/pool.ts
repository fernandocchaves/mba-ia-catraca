// Acesso ao Postgres. Sem ORM: cada feature escreve SQL explícito no próprio repositório.
import pg from 'pg';

export type Db = pg.Pool;

/**
 * Qualquer coisa com `.query()`: o pool (fora de transação) ou o client recebido
 * de `withTransaction` (dentro da transação, ex.: depois de `SELECT ... FOR UPDATE`).
 */
export type Queryable = { query: pg.Pool['query'] };

export function createPool(connectionString: string, max = 20): Db {
  const pool = new pg.Pool({ connectionString, max });
  // Erro em client ocioso (ex.: banco reiniciou) não pode derrubar o processo.
  pool.on('error', (err) => console.warn(`pg pool: ${err.message}`));
  return pool;
}

/**
 * Executa `fn` numa transação (BEGIN/COMMIT; ROLLBACK se lançar) com um client dedicado.
 * Use para toda regra que depende de contagem de vagas ou de status (lock da linha do evento).
 */
export async function withTransaction<T>(db: Db, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
