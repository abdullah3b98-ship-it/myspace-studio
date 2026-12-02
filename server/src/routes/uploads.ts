import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { ah, HttpError, isUuid, str } from '../lib/http.js';
import { requireAuth, uid } from '../middleware/auth.js';
import { ingestFile, workPath, assertFolder } from '../lib/ingest.js';
import { assertQuota } from '../lib/quota.js';

export const uploadsRouter = Router();
uploadsRouter.use(requireAuth);

interface Session { id: string; userId: string; name: string; mime: string; size: number; folderId: string | null; chunkSize: number; total: number; received: Set<number>; path: string; touched: number }
const sessions = new Map<string, Session>();

// expire abandoned uploads
setInterval(() => {
  const now = Date.now();
  for (const [id, s] of sessions) if (now - s.touched > 60 * 60 * 1000) { sessions.delete(id); fsp.rm(s.path, { force: true }).catch(() => {}); }
}, 10 * 60 * 1000).unref();

const fixName = (n: string) => {
  // multer gives latin1-decoded names; recover UTF-8 (Arabic names etc.)
  try { const d = Buffer.from(n, 'latin1').toString('utf8'); return d.includes('\uFFFD') ? n : d; } catch { return n; }
};

const folderOf = (v: unknown) => {
  if (v === undefined || v === null || v === '' || v === 'null' || v === 'root') return null;
  if (!isUuid(v)) throw new HttpError(400, 'Invalid folderId');
  return v;
};

// ---- direct multi-file upload (small files) ----
fs.mkdirSync(config.tmpDir, { recursive: true });
const direct = multer({ dest: config.tmpDir, limits: { fileSize: 64 * 1024 * 1024, files: 50 } });

uploadsRouter.post('/uploads', direct.array('files', 50), ah(async (req, res) => {
  const files = (req.files as Express.Multer.File[]) || [];
  try {
    if (!files.length) throw new HttpError(400, 'No files uploaded');
    const folderId = folderOf(req.body?.folderId);
    await assertFolder(uid(req), folderId);
    await assertQuota(uid(req), files.reduce((s, f) => s + f.size, 0));
    const out = [];
    for (const f of files) out.push(await ingestFile(uid(req), f.path, fixName(f.originalname), f.mimetype, folderId));
    res.status(201).json({ files: out });
  } finally {
    await Promise.all(files.map((f) => fsp.rm(f.path, { force: true })));
  }
}));

// ---- chunked upload (large files) ----
uploadsRouter.post('/uploads/init', ah(async (req, res) => {
  const name = str(req.body?.name, 'name', { max: 255 });
  const size = Number(req.body?.size);
  if (!Number.isFinite(size) || size < 0) throw new HttpError(400, 'Invalid size');
  if (size > config.maxUploadBytes) throw new HttpError(413, `File exceeds the ${Math.round(config.maxUploadBytes / 1048576)} MB upload limit`, 'too_large');
  const folderId = folderOf(req.body?.folderId);
  await assertFolder(uid(req), folderId);
  await assertQuota(uid(req), size);
  const id = crypto.randomUUID();
  const path = await workPath('.upload');
  await fsp.writeFile(path, '');
  const chunkSize = config.uploadChunkBytes;
  const total = Math.max(1, Math.ceil(size / chunkSize));
  sessions.set(id, { id, userId: uid(req), name, mime: typeof req.body?.mimeType === 'string' ? req.body.mimeType : '', size, folderId, chunkSize, total, received: new Set(), path, touched: Date.now() });
  res.status(201).json({ uploadId: id, chunkSize, totalChunks: total });
}));

const chunkUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.uploadChunkBytes + 1024, files: 1 } });

uploadsRouter.post('/uploads/chunk', chunkUpload.single('chunk'), ah(async (req, res) => {
  const s = sessions.get(String(req.body?.uploadId));
  if (!s || s.userId !== uid(req)) throw new HttpError(404, 'Upload session not found or expired');
  const index = Number(req.body?.index);
  if (!Number.isInteger(index) || index < 0 || index >= s.total) throw new HttpError(400, 'Invalid chunk index');
  const buf = req.file?.buffer;
  if (!buf) throw new HttpError(400, 'Missing chunk data');
  const expected = index === s.total - 1 ? s.size - index * s.chunkSize : s.chunkSize;
  if (buf.length !== expected && !(s.size === 0 && buf.length === 0)) throw new HttpError(400, `Chunk ${index} has wrong size`);
  const fh = await fsp.open(s.path, 'r+');
  try { await fh.write(buf, 0, buf.length, index * s.chunkSize); } finally { await fh.close(); }
  s.received.add(index); s.touched = Date.now();
  res.json({ received: s.received.size, total: s.total });
}));

uploadsRouter.post('/uploads/complete', ah(async (req, res) => {
  const s = sessions.get(String(req.body?.uploadId));
  if (!s || s.userId !== uid(req)) throw new HttpError(404, 'Upload session not found or expired');
  if (s.received.size !== s.total) throw new HttpError(400, `Upload incomplete (${s.received.size}/${s.total} chunks)`);
  sessions.delete(s.id);
  const st = await fsp.stat(s.path);
  if (st.size !== s.size) { await fsp.rm(s.path, { force: true }); throw new HttpError(400, 'Upload size mismatch'); }
  const file = await ingestFile(uid(req), s.path, s.name, s.mime, s.folderId);
  res.status(201).json({ file });
}));

uploadsRouter.delete('/uploads/:id', ah(async (req, res) => {
  const s = sessions.get(String(req.params.id));
  if (s && s.userId === uid(req)) { sessions.delete(s.id); await fsp.rm(s.path, { force: true }); }
  res.json({ ok: true });
}));
