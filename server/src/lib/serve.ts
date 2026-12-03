import type { Request, Response } from 'express';
import { storage } from './storage.js';
import { contentDisposition } from './http.js';
import { isUnsafeInline } from './categorize.js';

/** Stream a stored blob with HTTP Range support (video/audio seeking).
 *  S3-backed blobs are streamed directly from the bucket (Range forwarded);
 *  Postgres-backed blobs are served from the local cache. */
export async function sendBlob(req: Request, res: Response, o: { blobId: string; name: string; mime: string; download?: boolean; cache?: 'private' | 'public' }) {
  const info = await storage.meta(o.blobId);
  const size = info.size;
  const unsafe = isUnsafeInline(o.mime);
  const download = o.download || unsafe;
  res.setHeader('Content-Type', unsafe ? 'application/octet-stream' : o.mime || 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Disposition', contentDisposition(o.name, !download));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Chrome's PDF viewer refuses to render in a sandboxed document, everything else gets a locked-down CSP.
  if (o.mime !== 'application/pdf') res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.setHeader('Cache-Control', `${o.cache ?? 'private'}, max-age=3600`);
  res.setHeader('ETag', `"${o.blobId}"`);
  if (req.headers['if-none-match'] === `"${o.blobId}"` && !req.headers.range) { res.status(304).end(); return; }

  const range = req.headers.range;
  if (range && /^bytes=/.test(range)) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m) { res.status(416).setHeader('Content-Range', `bytes */${size}`).end(); return; }
    let start = m[1] === '' ? NaN : Number(m[1]);
    let end = m[2] === '' ? NaN : Number(m[2]);
    if (Number.isNaN(start)) { start = Math.max(0, size - end); end = size - 1; }
    if (Number.isNaN(end) || end >= size) end = size - 1;
    if (start > end || start >= size) { res.status(416).setHeader('Content-Range', `bytes */${size}`).end(); return; }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
    res.setHeader('Content-Length', String(end - start + 1));
    if (req.method === 'HEAD') { res.end(); return; }
    const { stream } = await storage.openRead(o.blobId, { start, end });
    stream.on('error', () => res.destroy());
    stream.pipe(res);
    return;
  }
  res.setHeader('Content-Length', String(size));
  if (req.method === 'HEAD') { res.end(); return; }
  const { stream } = await storage.openRead(o.blobId);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}
