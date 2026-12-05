import { getPool } from './pool.js';
import { SCHEMA_SQL } from './schema.js';
import { config, LEGACY_PG_QUOTA_BYTES } from '../config.js';

export async function migrate() {
  const c = await getPool().connect();
  try {
    await c.query('select pg_advisory_lock(727274)');
    await c.query(SCHEMA_SQL);
    // Existing databases created before the S3 work get the backend column added here.
    await c.query(`alter table blobs add column if not exists backend text not null default 'pg'`);
    await c.query(`
      do $m$ begin
        alter table blobs drop constraint if exists blobs_backend_check;
        alter table blobs add constraint blobs_backend_check check (backend in ('pg','s3'));
      exception when others then null;
      end $m$`);
    // Phase B: file/folder locks, job outputs saved to My Files, new studio job types.
    for (const t of ['files', 'folders']) {
      await c.query(`alter table ${t} add column if not exists is_locked boolean not null default false`);
      await c.query(`alter table ${t} add column if not exists lock_pin_hash text`);
    }
    await c.query(`alter table export_jobs add column if not exists saved_file_id uuid`);
    await c.query(`alter table export_jobs drop constraint if exists export_jobs_job_type_check`);
    await c.query(`alter table export_jobs add constraint export_jobs_job_type_check
                   check (job_type in ('video_quality','format_export','zip_export','video_custom','video_edit','slides_video'))`);
    // Jobs that were running when the server stopped can never finish.
    await c.query(`update export_jobs set status='failed', error_message='Server restarted during processing — please retry', completed_at=now()
                   where status in ('queued','processing')`);
    await c.query(`update media_renditions set status='failed', error_message='Server restarted during processing — please retry', completed_at=now()
                   where status in ('queued','processing')`);
    // Incomplete blobs from interrupted uploads
    await c.query(`delete from blobs where complete=false and created_at < now() - interval '1 hour'`);

    // When object storage is on, existing accounts that still have the old Postgres-safe
    // quota (500 MB or 1 GB) are raised to the new default (10 GB unless overridden).
    if (config.s3.enabled) {
      await c.query(
        `update users set storage_quota_bytes=$1, updated_at=now()
         where storage_quota_bytes = any($2::bigint[])`,
        [config.defaultQuotaBytes, [...LEGACY_PG_QUOTA_BYTES]],
      );
      await c.query(`alter table users alter column storage_quota_bytes set default ${Number(config.defaultQuotaBytes)}`)
    }
  } finally {
    await c.query('select pg_advisory_unlock(727274)').catch(() => {});
    c.release();
  }
}
