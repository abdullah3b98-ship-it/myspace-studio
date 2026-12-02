import { getPool } from './pool.js';
import { SCHEMA_SQL } from './schema.js';

export async function migrate() {
  const c = await getPool().connect();
  try {
    await c.query('select pg_advisory_lock(727274)');
    await c.query(SCHEMA_SQL);
    // Jobs that were running when the server stopped can never finish.
    await c.query(`update export_jobs set status='failed', error_message='Server restarted during processing — please retry', completed_at=now()
                   where status in ('queued','processing')`);
    await c.query(`update media_renditions set status='failed', error_message='Server restarted during processing — please retry', completed_at=now()
                   where status in ('queued','processing')`);
    // Incomplete blobs from interrupted uploads
    await c.query(`delete from blobs where complete=false and created_at < now() - interval '1 hour'`);
  } finally {
    await c.query('select pg_advisory_unlock(727274)').catch(() => {});
    c.release();
  }
}
