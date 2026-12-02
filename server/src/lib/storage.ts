/**
 * Blob storage abstraction. The default adapter stores file bytes in PostgreSQL
 * (`blobs` + `file_blobs` tables, chunked bytea) so data survives restarts/redeploys,
 * with a local disk cache for fast Range requests, FFmpeg input and repeat downloads.
 * Another adapter (S3, Supabase Storage, …) can implement `BlobStorage` and be swapped in.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { getPool, one, query } from '../db/pool.js';

export interface StoredBlob { id: string; size: number; sha256: string }

export interface BlobStorage {
  putFile(ownerId: string, filePath: string, kind?: string): Promise<StoredBlob>;
  /** Absolute local path to a complete copy of the blob (downloads into cache if needed). */
  localPath(blobId: string): Promise<string>;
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

class PgBlobStorage implements BlobStorage {
  private inflight = new Map<string, Promise<string>>();

  private cachePath(id: string) { return path.join(config.cacheDir, id); }

  async putFile(ownerId: string, filePath: string, kind = 'file'): Promise<StoredBlob> {
    const st = await fsp.stat(filePath);
    const chunkSize = config.blobChunkBytes;
    const row = await one<{ id: string }>(
      `insert into blobs (owner_id, size_bytes, chunk_size, kind) values ($1,$2,$3,$4) returning id`,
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
    // warm cache
    try {
      await fsp.mkdir(config.cacheDir, { recursive: true });
      await fsp.copyFile(filePath, this.cachePath(id));
      void this.evict();
    } catch { /* cache is best effort */ }
    return { id, size: st.size, sha256: sha };
  }

  async localPath(blobId: string): Promise<string> {
    const p = this.cachePath(blobId);
    const meta = await one<{ size_bytes: number; chunk_count: number; complete: boolean }>(
      'select size_bytes, chunk_count, complete from blobs where id=$1', [blobId]);
    if (!meta || !meta.complete) throw Object.assign(new Error('Blob not found'), { status: 404 });
    try {
      const st = await fsp.stat(p);
      if (st.size === meta.size_bytes) {
        const now = new Date();
        fsp.utimes(p, now, st.mtime).catch(() => {});
        return p;
      }
    } catch { /* not cached */ }
    let pr = this.inflight.get(blobId);
    if (!pr) {
      pr = this.download(blobId, meta.chunk_count, p).finally(() => this.inflight.delete(blobId));
      this.inflight.set(blobId, pr);
    }
    return pr;
  }

  private async download(blobId: string, chunkCount: number, dest: string): Promise<string> {
    await fsp.mkdir(config.cacheDir, { recursive: true });
    const part = `${dest}.${process.pid}.${Date.now()}.part`;
    const fh = await fsp.open(part, 'w');
    try {
      const BATCH = 4;
      for (let i = 0; i < chunkCount; i += BATCH) {
        const rows = await query<{ chunk_index: number; data: Buffer }>(
          'select chunk_index, data from file_blobs where id=$1 and chunk_index >= $2 and chunk_index < $3 order by chunk_index',
          [blobId, i, i + BATCH]);
        for (const r of rows) await fh.write(r.data);
      }
    } finally {
      await fh.close();
    }
    await fsp.rename(part, dest);
    void this.evict();
    return dest;
  }

  async remove(blobIds: (string | null | undefined)[]) {
    const ids = [...new Set(blobIds.filter((x): x is string => !!x))];
    if (!ids.length) return;
    await query('delete from blobs where id = any($1::uuid[])', [ids]);
    await Promise.all(ids.map((id) => fsp.rm(this.cachePath(id), { force: true })));
  }

  async copy(blobId: string, ownerId: string, kind = 'file'): Promise<StoredBlob> {
    const src = await one<{ size_bytes: number; chunk_size: number; chunk_count: number; sha256: string }>(
      'select size_bytes, chunk_size, chunk_count, sha256 from blobs where id=$1 and owner_id=$2 and complete', [blobId, ownerId]);
    if (!src) throw Object.assign(new Error('Blob not found'), { status: 404 });
    const row = await one<{ id: string }>(
      `insert into blobs (owner_id, size_bytes, chunk_size, chunk_count, sha256, kind, complete) values ($1,$2,$3,$4,$5,$6,true) returning id`,
      [ownerId, src.size_bytes, src.chunk_size, src.chunk_count, src.sha256, kind]);
    await query('insert into file_blobs (id, owner_id, chunk_index, data) select $1, owner_id, chunk_index, data from file_blobs where id=$2', [row!.id, blobId]);
    return { id: row!.id, size: src.size_bytes, sha256: src.sha256 };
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

export const storage: BlobStorage = new PgBlobStorage();
