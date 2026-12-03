/**
 * Blob storage abstraction.
 *
 * Default: PostgreSQL (`blobs` + chunked `file_blobs` bytea) so data survives
 * restarts without an object store.
 *
 * When S3_ENDPOINT + S3_ACCESS_KEY_ID + S3_SECRET_ACCESS_KEY + S3_BUCKET are set,
 * new uploads, thumbnails, renditions and exports are written to the S3-compatible
 * bucket (Cloudflare R2 / Backblaze B2 / AWS S3) at `blobs/<blob_id>`. Existing
 * Postgres-backed blobs keep working — each row records its `backend` (`pg` | `s3`).
 *
 * HTTP downloads stream (with Range) straight from S3 when the blob lives there.
 * FFmpeg / ZIP still use `localPath()`, which pulls a complete copy into the
 * local LRU cache and leaves eviction to the existing cache budget.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { config } from '../config.js';
import { getPool, one, query } from '../db/pool.js';
import { createConfiguredS3Store, s3ObjectKey, type ObjectStore } from './s3.js';

export interface StoredBlob { id: string; size: number; sha256: string; backend: 'pg' | 's3' }

export interface BlobMeta {
  id: string; size: number; backend: 'pg' | 's3'; sha256: string | null; complete: boolean;
  chunkCount: number;
}

export interface ReadHandle {
  stream: Readable;
  size: number;
  contentLength: number;
  start: number;
  end: number;
}

export interface BlobStorage {
  putFile(ownerId: string, filePath: string, kind?: string): Promise<StoredBlob>;
  /** Absolute local path to a complete copy of the blob (downloads into cache if needed). */
  localPath(blobId: string): Promise<string>;
  /** Stream a blob (optionally a byte range) without requiring a full local copy for S3 objects. */
  openRead(blobId: string, range?: { start: number; end: number }): Promise<ReadHandle>;
  meta(blobId: string): Promise<BlobMeta>;
  remove(blobIds: (string | null | undefined)[]): Promise<void>;
  copy(blobId: string, ownerId: string, kind?: string): Promise<StoredBlob>;
  usage(ownerId: string): Promise<number>;
}

export async function sha256File(filePath: string): Promise<string> {
  const h = crypto.createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    fs.createReadStream(filePath).on('data', (d) => h.update(d)).on('end', () => resolve()).on('error', reject);
  });
  return h.digest('hex');
}

type Backend = 'pg' | 's3';

export class StudioStorage implements BlobStorage {
  private inflight = new Map<string, Promise<string>>();
  constructor(private readonly objects: ObjectStore | null = createConfiguredS3Store(config.s3)) {}

  get writeBackend(): Backend { return this.objects ? 's3' : 'pg'; }

  private cachePath(id: string) { return path.join(config.cacheDir, id); }

  async meta(blobId: string): Promise<BlobMeta> {
    const row = await one<{ id: string; size_bytes: number; chunk_count: number; complete: boolean; sha256: string | null; backend?: string }>(
      'select id, size_bytes, chunk_count, complete, sha256, backend from blobs where id=$1', [blobId]);
    if (!row || !row.complete) throw Object.assign(new Error('Blob not found'), { status: 404 });
    let backend: Backend = row.backend === 's3' ? 's3' : 'pg';
    // Rows written before the backend column existed default to 'pg'. If there are
    // no chunks but an S3 object is present, treat it as S3 so old detections still work.
    if (backend === 'pg' && this.objects && Number(row.chunk_count) === 0) {
      const hit = await this.objects.head(s3ObjectKey(blobId));
      if (hit) backend = 's3';
    }
    return { id: row.id, size: Number(row.size_bytes), backend, sha256: row.sha256, complete: row.complete, chunkCount: Number(row.chunk_count) };
  }

  async putFile(ownerId: string, filePath: string, kind = 'file'): Promise<StoredBlob> {
    if (this.objects) return this.putS3(ownerId, filePath, kind);
    return this.putPg(ownerId, filePath, kind);
  }

  private async putS3(ownerId: string, filePath: string, kind: string): Promise<StoredBlob> {
    const st = await fsp.stat(filePath);
    const sha = await sha256File(filePath);
    const row = await one<{ id: string }>(
      `insert into blobs (owner_id, size_bytes, chunk_size, chunk_count, sha256, kind, complete, backend)
       values ($1,$2,0,0,$3,$4,false,'s3') returning id`,
      [ownerId, st.size, sha, kind]);
    const id = row!.id;
    try {
      await this.objects!.putFile(s3ObjectKey(id), filePath, st.size);
      await query('update blobs set complete=true where id=$1', [id]);
    } catch (e) {
      await this.objects!.delete([s3ObjectKey(id)]).catch(() => {});
      await query('delete from blobs where id=$1', [id]).catch(() => {});
      throw e;
    }
    await this.warmCache(id, filePath);
    return { id, size: st.size, sha256: sha, backend: 's3' };
  }

  private async putPg(ownerId: string, filePath: string, kind: string): Promise<StoredBlob> {
    const st = await fsp.stat(filePath);
    const chunkSize = config.blobChunkBytes;
    const row = await one<{ id: string }>(
      `insert into blobs (owner_id, size_bytes, chunk_size, kind, backend) values ($1,$2,$3,$4,'pg') returning id`,
      [ownerId, st.size, chunkSize, kind]);
    const id = row!.id;
    const hash = crypto.createHash('sha256');
    const fh = await fsp.open(filePath, 'r');
    let index = 0;
    try {
      const buf = Buffer.allocUnsafe(chunkSize);
      let pos = 0;
      while (pos < st.size || (st.size === 0 && index === 0)) {
        const { bytesRead } = await fh.read(buf, 0, chunkSize, pos);
        const chunk = Buffer.from(buf.subarray(0, bytesRead));
        hash.update(chunk);
        await getPool().query('insert into file_blobs (id, owner_id, chunk_index, data) values ($1,$2,$3,$4)', [id, ownerId, index, chunk]);
        index++; pos += bytesRead;
        if (bytesRead === 0) break;
      }
    } catch (e) {
      await query('delete from blobs where id=$1', [id]).catch(() => {});
      throw e;
    } finally {
      await fh.close();
    }
    const sha = hash.digest('hex');
    await query('update blobs set chunk_count=$2, sha256=$3, complete=true where id=$1', [id, index, sha]);
    await this.warmCache(id, filePath);
    return { id, size: st.size, sha256: sha, backend: 'pg' };
  }

  private async warmCache(id: string, filePath: string) {
    try {
      await fsp.mkdir(config.cacheDir, { recursive: true });
      await fsp.copyFile(filePath, this.cachePath(id));
      void this.evict();
    } catch { /* cache is best effort */ }
  }

  async localPath(blobId: string): Promise<string> {
    const info = await this.meta(blobId);
    const p = this.cachePath(blobId);
    try {
      const st = await fsp.stat(p);
      if (st.size === info.size) {
        const now = new Date();
        fsp.utimes(p, now, st.mtime).catch(() => {});
        return p;
      }
    } catch { /* not cached */ }
    let pr = this.inflight.get(blobId);
    if (!pr) {
      pr = this.download(blobId, info, p).finally(() => this.inflight.delete(blobId));
      this.inflight.set(blobId, pr);
    }
    return pr;
  }

  private async download(blobId: string, info: BlobMeta, dest: string): Promise<string> {
    await fsp.mkdir(config.cacheDir, { recursive: true });
    const part = `${dest}.${process.pid}.${Date.now()}.part`;
    try {
      if (info.backend === 's3') {
        if (!this.objects) throw Object.assign(new Error('Blob is stored in object storage but S3 is not configured'), { status: 503 });
        const { stream } = await this.objects.getStream(s3ObjectKey(blobId));
        await fsp.writeFile(part, stream);
      } else {
        const fh = await fsp.open(part, 'w');
        try {
          const BATCH = 4;
          for (let i = 0; i < info.chunkCount; i += BATCH) {
            const rows = await query<{ chunk_index: number; data: Buffer }>(
              'select chunk_index, data from file_blobs where id=$1 and chunk_index >= $2 and chunk_index < $3 order by chunk_index',
              [blobId, i, i + BATCH]);
            for (const r of rows) await fh.write(r.data);
          }
        } finally {
          await fh.close();
        }
      }
      await fsp.rename(part, dest);
    } catch (e) {
      await fsp.rm(part, { force: true }).catch(() => {});
      throw e;
    }
    void this.evict();
    return dest;
  }

  async openRead(blobId: string, range?: { start: number; end: number }): Promise<ReadHandle> {
    const info = await this.meta(blobId);
    const size = info.size;
    let start = range?.start ?? 0;
    let end = range?.end ?? (size === 0 ? 0 : size - 1);
    if (size === 0) return { stream: Readable.from(Buffer.alloc(0)), size, contentLength: 0, start: 0, end: 0 };
    if (start < 0 || end < start || start >= size) {
      throw Object.assign(new Error('Invalid range'), { status: 416, size });
    }
    if (end >= size) end = size - 1;

    if (info.backend === 's3') {
      if (!this.objects) throw Object.assign(new Error('Blob is stored in object storage but S3 is not configured'), { status: 503 });
      const { stream, contentLength, totalSize } = await this.objects.getStream(s3ObjectKey(blobId), { start, end });
      return { stream, size: totalSize, contentLength, start, end };
    }

    const p = await this.localPath(blobId);
    return {
      stream: fs.createReadStream(p, { start, end }),
      size,
      contentLength: end - start + 1,
      start,
      end,
    };
  }

  async remove(blobIds: (string | null | undefined)[]) {
    const ids = [...new Set(blobIds.filter((x): x is string => !!x))];
    if (!ids.length) return;
    // Inspect backends before (or even after) the rows disappear — account deletion
    // cascades the `blobs` rows first, then calls remove() with the collected ids.
    // Always attempt the S3 key delete when an object store is configured; S3
    // DeleteObjects is idempotent for missing keys.
    if (this.objects) {
      await this.objects.delete(ids.map(s3ObjectKey)).catch((e) => {
        console.error('[storage] S3 delete failed', (e as Error).message);
      });
    }
    await query('delete from blobs where id = any($1::uuid[])', [ids]).catch(() => {});
    await Promise.all(ids.map((id) => fsp.rm(this.cachePath(id), { force: true })));
  }

  async copy(blobId: string, ownerId: string, kind = 'file'): Promise<StoredBlob> {
    const src = await one<{ size_bytes: number; chunk_size: number; chunk_count: number; sha256: string; backend: string }>(
      'select size_bytes, chunk_size, chunk_count, sha256, backend from blobs where id=$1 and owner_id=$2 and complete', [blobId, ownerId]);
    if (!src) throw Object.assign(new Error('Blob not found'), { status: 404 });
    const srcBackend: Backend = src.backend === 's3' ? 's3' : 'pg';

    // Prefer a server-side copy when source and destination share a backend.
    if (this.objects && this.writeBackend === 's3' && srcBackend === 's3') {
      const row = await one<{ id: string }>(
        `insert into blobs (owner_id, size_bytes, chunk_size, chunk_count, sha256, kind, complete, backend)
         values ($1,$2,0,0,$3,$4,false,'s3') returning id`,
        [ownerId, src.size_bytes, src.sha256, kind]);
      try {
        await this.objects.copy(s3ObjectKey(blobId), s3ObjectKey(row!.id));
        await query('update blobs set complete=true where id=$1', [row!.id]);
      } catch (e) {
        await this.objects.delete([s3ObjectKey(row!.id)]).catch(() => {});
        await query('delete from blobs where id=$1', [row!.id]).catch(() => {});
        throw e;
      }
      return { id: row!.id, size: Number(src.size_bytes), sha256: src.sha256, backend: 's3' };
    }

    if (this.writeBackend === 'pg' && srcBackend === 'pg') {
      const row = await one<{ id: string }>(
        `insert into blobs (owner_id, size_bytes, chunk_size, chunk_count, sha256, kind, complete, backend) values ($1,$2,$3,$4,$5,$6,true,'pg') returning id`,
        [ownerId, src.size_bytes, src.chunk_size, src.chunk_count, src.sha256, kind]);
      await query('insert into file_blobs (id, owner_id, chunk_index, data) select $1, owner_id, chunk_index, data from file_blobs where id=$2', [row!.id, blobId]);
      return { id: row!.id, size: Number(src.size_bytes), sha256: src.sha256, backend: 'pg' };
    }

    // Cross-backend (e.g. copy a legacy Postgres file after S3 was turned on):
    // materialise locally, then write through the current backend.
    const p = await this.localPath(blobId);
    return this.putFile(ownerId, p, kind);
  }

  async usage(ownerId: string) {
    const r = await one<{ total: number }>('select coalesce(sum(size_bytes),0)::bigint as total from blobs where owner_id=$1', [ownerId]);
    return Number(r?.total ?? 0);
  }

  private evicting = false;
  private async evict() {
    if (this.evicting) return;
    this.evicting = true;
    try {
      const names = await fsp.readdir(config.cacheDir);
      const entries: { p: string; size: number; at: number }[] = [];
      let total = 0;
      for (const n of names) {
        if (n.endsWith('.part')) continue;
        const p = path.join(config.cacheDir, n);
        try { const st = await fsp.stat(p); entries.push({ p, size: st.size, at: st.atimeMs }); total += st.size; } catch { /* gone */ }
      }
      if (total <= config.cacheMaxBytes) return;
      entries.sort((a, b) => a.at - b.at);
      for (const e of entries) {
        if (total <= config.cacheMaxBytes * 0.8) break;
        await fsp.rm(e.p, { force: true });
        total -= e.size;
      }
    } catch { /* ignore */ } finally {
      this.evicting = false;
    }
  }
}

export const storage: BlobStorage = new StudioStorage();
