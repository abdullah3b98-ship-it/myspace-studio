import pg from 'pg';
import { config } from '../config.js';

// bigint (int8) -> JS number (safe for our sizes < 2^53)
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));

let pool: pg.Pool | null = null;

export function getPool(): pg.Pool {
  if (!pool) {
    if (!config.databaseUrl) throw new Error('DATABASE_URL is not configured');
    const needsSsl = /render\.com|sslmode=require/.test(config.databaseUrl) && !/sslmode=disable/.test(config.databaseUrl);
    pool = new pg.Pool({
      connectionString: config.databaseUrl,
      max: 8,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
    });
    pool.on('error', (e) => console.error('[db] pool error', e.message));
  }
  return pool;
}

export async function query<T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []): Promise<T[]> {
  const r = await getPool().query<T>(text, params as any[]);
  return r.rows;
}

export async function one<T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await getPool().connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export async function closePool() {
  if (pool) { await pool.end(); pool = null; }
}
