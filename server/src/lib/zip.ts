import fs from 'node:fs';
import path from 'node:path';
import type { Writable } from 'node:stream';
import { ZipArchive } from 'archiver';

export interface ZipEntry {
  /** path inside the archive, may include folders ("Album/photo.jpg") */
  name: string;
  /** resolves to a local file path (lazy so large sets stream one at a time) */
  source: () => Promise<string>;
  date?: Date;
  /** originating file row (used to drop PIN-protected files) */
  fileId?: string;
}

const STORE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic', 'mp4', 'm4v', 'mov', 'webm', 'mkv', 'mp3', 'm4a', 'aac', 'ogg', 'opus', 'flac', 'zip', 'rar', '7z', 'gz', 'xz', 'bz2', 'pdf', 'docx', 'xlsx', 'pptx']);

/** Make every path in the archive unique: "a.jpg", "a (2).jpg", … */
export function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>();
  return names.map((raw) => {
    const clean = raw.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.' && s !== '..').join('/') || 'file';
    let candidate = clean;
    const ext = path.posix.extname(clean);
    const base = clean.slice(0, clean.length - ext.length);
    let i = 2;
    while (seen.has(candidate.toLowerCase())) candidate = `${base} (${i++})${ext}`;
    seen.add(candidate.toLowerCase());
    return candidate;
  });
}

/**
 * Stream a ZIP into `out`. Entries are resolved one at a time so memory stays flat.
 * Resolves with the number of bytes written.
 */
export async function writeZip(entries: ZipEntry[], out: Writable, opts: { signal?: AbortSignal; onEntry?: (done: number, total: number) => void } = {}): Promise<number> {
  const archive = new ZipArchive({ zlib: { level: 6 } });
  const names = uniqueNames(entries.map((e) => e.name));
  const done = new Promise<number>((resolve, reject) => {
    archive.on('error', reject);
    archive.on('warning', (e: any) => { if (e?.code !== 'ENOENT') reject(e); });
    out.on('error', reject);
    out.on('close', () => resolve(archive.pointer()));
    out.on('finish', () => resolve(archive.pointer()));
  });
  archive.pipe(out);
  const abort = () => archive.abort();
  opts.signal?.addEventListener('abort', abort, { once: true });
  try {
    for (let i = 0; i < entries.length; i++) {
      if (opts.signal?.aborted) throw new Error('Canceled');
      const p = await entries[i].source();
      const ext = path.extname(names[i]).slice(1).toLowerCase();
      const stream = fs.createReadStream(p);
      await new Promise<void>((resolve, reject) => {
        stream.on('error', reject);
        stream.on('end', () => resolve());
        archive.append(stream, { name: names[i], date: entries[i].date, store: STORE_EXT.has(ext) } as any);
      });
      opts.onEntry?.(i + 1, entries.length);
    }
    await archive.finalize();
    return await done;
  } finally {
    opts.signal?.removeEventListener('abort', abort);
  }
}
