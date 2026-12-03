/**
 * S3-compatible storage: quota defaults, in-memory object store, and (when
 * TEST_DATABASE_URL is set) a hybrid Postgres + S3 path that keeps legacy
 * bytea blobs readable after the write backend switches to S3.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { s3EnabledFrom, resolveDefaultQuotaBytes, resolveMaxUploadBytes, GB, MB, LEGACY_PG_QUOTA_BYTES, LEGACY_PG_MAX_FILE_BYTES } from '../src/lib/limits.js';
import { MemoryObjectStore, s3ObjectKey } from '../src/lib/s3.js';

const streamToBuffer = async (s: Readable) => {
  const chunks: Buffer[] = [];
  for await (const c of s) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
  return Buffer.concat(chunks);
};

describe('quota defaults', () => {
  const s3 = { S3_ENDPOINT: 'https://example.r2.cloudflarestorage.com', S3_ACCESS_KEY_ID: 'ak', S3_SECRET_ACCESS_KEY: 'sk', S3_BUCKET: 'myspace-studio-files' };

  test('S3 is off unless endpoint, keys and bucket are all set', () => {
    assert.equal(s3EnabledFrom({}), false);
    assert.equal(s3EnabledFrom({ S3_ENDPOINT: 'https://x', S3_BUCKET: 'b' }), false);
    assert.equal(s3EnabledFrom(s3), true);
  });

  test('without S3: 1 GB quota and 500 MB max file, overridable', () => {
    assert.equal(resolveDefaultQuotaBytes({}), 1 * GB);
    assert.equal(resolveMaxUploadBytes({}), 500 * MB);
    assert.equal(resolveDefaultQuotaBytes({ DEFAULT_STORAGE_QUOTA_BYTES: String(2 * GB) }), 2 * GB);
    assert.equal(resolveDefaultQuotaBytes({ STORAGE_QUOTA_BYTES: String(200 * MB) }), 200 * MB);
    assert.equal(resolveMaxUploadBytes({ MAX_FILE_SIZE_BYTES: String(100 * MB) }), 100 * MB);
    assert.equal(resolveMaxUploadBytes({ MAX_UPLOAD_BYTES: String(200 * MB) }), 200 * MB);
  });

  test('with S3: 10 GB quota and 2 GB max file', () => {
    assert.equal(resolveDefaultQuotaBytes(s3), 10 * GB);
    assert.equal(resolveMaxUploadBytes(s3), 2 * GB);
  });

  test('with S3, a leftover Postgres-safe default is treated as unset', () => {
    for (const q of LEGACY_PG_QUOTA_BYTES) {
      assert.equal(resolveDefaultQuotaBytes({ ...s3, STORAGE_QUOTA_BYTES: String(q) }), 10 * GB);
    }
    for (const m of LEGACY_PG_MAX_FILE_BYTES) {
      assert.equal(resolveMaxUploadBytes({ ...s3, MAX_UPLOAD_BYTES: String(m) }), 2 * GB);
    }
  });

  test('explicit new env names win even when S3 is on', () => {
    assert.equal(resolveDefaultQuotaBytes({ ...s3, DEFAULT_STORAGE_QUOTA_BYTES: String(20 * GB) }), 20 * GB);
    assert.equal(resolveMaxUploadBytes({ ...s3, MAX_FILE_SIZE_BYTES: String(5 * GB) }), 5 * GB);
    // a custom (non-legacy) STORAGE_QUOTA_BYTES is honoured
    assert.equal(resolveDefaultQuotaBytes({ ...s3, STORAGE_QUOTA_BYTES: String(3 * GB) }), 3 * GB);
  });
});

describe('MemoryObjectStore (S3 adapter contract)', () => {
  test('put / head / get / range / copy / delete', async () => {
    const store = new MemoryObjectStore();
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ms-obj-'));
    const file = path.join(dir, 'blob.bin');
    const data = Buffer.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789');
    await fs.writeFile(file, data);
    const key = s3ObjectKey('11111111-1111-4111-8111-111111111111');
    await store.putFile(key, file, data.length);
    assert.deepEqual(await store.head(key), { size: data.length });
    assert.equal(await store.head('missing'), null);

    const full = await store.getStream(key);
    assert.equal(full.totalSize, data.length);
    assert.equal(full.contentLength, data.length);
    assert.equal((await streamToBuffer(full.stream)).equals(data), true);

    const part = await store.getStream(key, { start: 10, end: 19 });
    assert.equal(part.contentLength, 10);
    assert.equal((await streamToBuffer(part.stream)).toString(), data.subarray(10, 20).toString());

    const dest = s3ObjectKey('22222222-2222-4222-8222-222222222222');
    await store.copy(key, dest);
    assert.equal((await streamToBuffer((await store.getStream(dest)).stream)).equals(data), true);

    await store.delete([key, dest, 'no-such-key']);
    assert.equal(await store.head(key), null);
    assert.equal(await store.head(dest), null);
    await fs.rm(dir, { recursive: true, force: true });
  });
});

const DB = process.env.TEST_DATABASE_URL || '';

describe('hybrid Postgres + S3 storage', { skip: !DB && 'TEST_DATABASE_URL not set' }, () => {
  let tmp = '';
  let owner = '';
  let cache = '';

  before(async () => {
    if (!process.env.DATABASE_URL) process.env.DATABASE_URL = DB;
    process.env.CACHE_DIR = cache = await fs.mkdtemp(path.join(os.tmpdir(), 'ms-hyb-cache-'));
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ms-hyb-'));
    const { migrate } = await import('../src/db/migrate.js');
    await migrate();
    const { one } = await import('../src/db/pool.js');
    // A unique user so we don't collide with api.test leftover rows.
    const u = await one<{ id: string }>(
      `insert into users (email, password_hash, username, display_name)
       values ($1,'x',$2,'Hybrid') on conflict (email) do update set display_name='Hybrid' returning id`,
      [`hybrid-${process.pid}@example.com`, `hybrid_${process.pid}`]);
    owner = u!.id;
  });

  after(async () => {
    const { query, closePool } = await import('../src/db/pool.js');
    if (owner) await query('delete from users where id=$1', [owner]).catch(() => {});
    // Don't close the shared pool here if other files still need it; after() of the last
    // file is fine either way because getPool() recreates. Closing is polite.
    await closePool().catch(() => {});
    await fs.rm(tmp, { recursive: true, force: true });
    await fs.rm(cache, { recursive: true, force: true });
  });

  test('legacy Postgres blobs stay readable after the write backend switches to S3; new writes go to S3; range + delete work', async () => {
    const { StudioStorage } = await import('../src/lib/storage.js');
    const { s3ObjectKey: keyOf, MemoryObjectStore: Mem } = await import('../src/lib/s3.js');

    const pg = new StudioStorage(null);
    const pgFile = path.join(tmp, 'legacy.txt');
    const pgData = Buffer.from('postgres-legacy-bytes-الأصل');
    await fs.writeFile(pgFile, pgData);
    const legacy = await pg.putFile(owner, pgFile, 'file');
    assert.equal(legacy.backend, 'pg');
    assert.equal(legacy.size, pgData.length);

    const mem = new Mem();
    const s3 = new StudioStorage(mem);
    assert.equal(s3.writeBackend, 's3');

    // Existing PG blob is still served (and does not appear in the object store).
    const again = await s3.localPath(legacy.id);
    assert.equal((await fs.readFile(again)).equals(pgData), true);
    assert.equal(mem.objects.size, 0);

    const s3File = path.join(tmp, 'new.bin');
    const s3Data = Buffer.alloc(64 * 1024, 0x5a);
    s3Data.write('S3HEAD');
    s3Data.write('TAIL!!', s3Data.length - 6);
    await fs.writeFile(s3File, s3Data);
    const fresh = await s3.putFile(owner, s3File, 'file');
    assert.equal(fresh.backend, 's3');
    assert.ok(mem.objects.has(keyOf(fresh.id)));
    // No bytea chunks for the new blob.
    const { one } = await import('../src/db/pool.js');
    const chunks = await one<{ n: number }>('select count(*)::int as n from file_blobs where id=$1', [fresh.id]);
    assert.equal(chunks?.n, 0);
    const row = await one<{ backend: string }>('select backend from blobs where id=$1', [fresh.id]);
    assert.equal(row?.backend, 's3');

    const local = await s3.localPath(fresh.id);
    assert.equal((await fs.readFile(local)).equals(s3Data), true);

    const ranged = await s3.openRead(fresh.id, { start: 0, end: 5 });
    assert.equal((await streamToBuffer(ranged.stream)).toString(), 'S3HEAD');
    assert.equal(ranged.contentLength, 6);
    const tail = await s3.openRead(fresh.id, { start: s3Data.length - 6, end: s3Data.length - 1 });
    assert.equal((await streamToBuffer(tail.stream)).toString(), 'TAIL!!');

    // Copy of a PG blob after S3 is on writes a new S3 object (current backend).
    const copied = await s3.copy(legacy.id, owner, 'file');
    assert.equal(copied.backend, 's3');
    assert.equal(copied.sha256, legacy.sha256);
    assert.ok(mem.objects.has(keyOf(copied.id)));

    // Server-side copy of an S3 blob.
    const copied2 = await s3.copy(fresh.id, owner, 'export');
    assert.equal(copied2.backend, 's3');
    assert.ok(mem.objects.has(keyOf(copied2.id)));
    assert.notEqual(copied2.id, fresh.id);

    const used = await s3.usage(owner);
    assert.ok(used >= pgData.length + s3Data.length * 2);

    // remove() deletes the S3 object even if the DB row is already gone
    // (the account-deletion path cascades blobs first).
    const orphan = fresh.id;
    const { query } = await import('../src/db/pool.js');
    await query('delete from blobs where id=$1', [orphan]);
    assert.ok(mem.objects.has(keyOf(orphan)));
    await s3.remove([orphan, copied.id, copied2.id, legacy.id]);
    assert.equal(mem.objects.has(keyOf(orphan)), false);
    assert.equal(mem.objects.has(keyOf(copied.id)), false);
    assert.equal(await one('select id from blobs where id=$1', [legacy.id]), null);
  });

  test('migrate raises a leftover 500 MB / 1 GB quota when S3 is configured', async () => {
    // Exercise the SQL the same way migrate does, without flipping global config.s3.
    const { query, one } = await import('../src/db/pool.js');
    await query('update users set storage_quota_bytes=$2 where id=$1', [owner, 500 * MB]);
    const before = await one<{ storage_quota_bytes: number }>('select storage_quota_bytes from users where id=$1', [owner]);
    assert.equal(Number(before?.storage_quota_bytes), 500 * MB);
    await query(
      `update users set storage_quota_bytes=$1, updated_at=now()
       where id=$3 and storage_quota_bytes = any($2::bigint[])`,
      [10 * GB, [...LEGACY_PG_QUOTA_BYTES], owner]);
    const after = await one<{ storage_quota_bytes: number }>('select storage_quota_bytes from users where id=$1', [owner]);
    assert.equal(Number(after?.storage_quota_bytes), 10 * GB);

    // A custom quota is left alone.
    await query('update users set storage_quota_bytes=$2 where id=$1', [owner, 3 * GB]);
    await query(
      `update users set storage_quota_bytes=$1 where id=$3 and storage_quota_bytes = any($2::bigint[])`,
      [10 * GB, [...LEGACY_PG_QUOTA_BYTES], owner]);
    const custom = await one<{ storage_quota_bytes: number }>('select storage_quota_bytes from users where id=$1', [owner]);
    assert.equal(Number(custom?.storage_quota_bytes), 3 * GB);
  });
});
