import fsp from 'node:fs/promises';
import path from 'node:path';
import { ingestFile, workPath, presentFile } from '../lib/ingest.js';
import { Router } from 'express';
import { one, query } from '../db/pool.js';
import { ah, HttpError, uuidParam, uuidList, isUuid, str } from '../lib/http.js';
import { requireAuth, uid } from '../middleware/auth.js';
import { enqueue, cancelJob } from '../lib/jobs.js';
import { sendBlob } from '../lib/serve.js';
import { storage } from '../lib/storage.js';
import { qualityByLabel, convertibleQualities, targetDimensions } from '../lib/media.js';
import { logActivity } from '../lib/activity.js';
import { blockedAmong, blockedFileIds } from '../lib/locks.js';
import { folderEntries, albumEntries } from '../lib/collect.js';

export const jobsRouter = Router();
jobsRouter.use(requireAuth);

const FORMATS: Record<string, string[]> = {
  image: ['png', 'jpg', 'webp'], gif: ['png', 'jpg', 'webp'],
  video: ['mp4', 'webm', 'mp3', 'wav', 'flac'],
  audio: ['mp3', 'wav', 'flac'],
};

const present = (j: any) => { const { output_blob_id, ...rest } = j; return { ...rest, has_output: !!output_blob_id }; };

jobsRouter.get('/jobs', ah(async (req, res) => {
  const rows = await query('select * from export_jobs where user_id=$1 order by created_at desc limit 300', [uid(req)]);
  res.json({ jobs: rows.map(present) });
}));

jobsRouter.get('/jobs/:id', ah(async (req, res) => {
  const j = await one('select * from export_jobs where id=$1 and user_id=$2', [uuidParam(req), uid(req)]);
  if (!j) throw new HttpError(404, 'Job not found');
  res.json({ job: present(j) });
}));

/** Format export: one job per file (multi-file export supported). */
jobsRouter.post('/exports', ah(async (req, res) => {
  const u = uid(req);
  const ids = uuidList(req.body?.fileIds, 'fileIds', 200);
  const format = String(req.body?.format || '').toLowerCase();
  const quality = Math.max(10, Math.min(100, Number(req.body?.quality) || 85));
  const resolution = req.body?.resolution ? String(req.body.resolution) : null;
  if (resolution && !qualityByLabel(resolution)) throw new HttpError(400, 'Unknown resolution');
  const bitrate = req.body?.bitrate ? Math.max(64, Math.min(320, Number(req.body.bitrate) || 192)) : null;
  const sampleRate = [22050, 44100, 48000, 96000].includes(Number(req.body?.sampleRate)) ? Number(req.body.sampleRate) : null;
  const maxDimension = req.body?.maxDimension ? Math.max(16, Math.min(16384, Number(req.body.maxDimension) || 0)) : null;
  const files = await query('select * from files where user_id=$1 and id = any($2::uuid[]) and not is_deleted', [u, ids]);
  if (!files.length) throw new HttpError(404, 'No files found');
  if ((await blockedFileIds(req, u, files)).size) throw new HttpError(423, 'Enter the PIN of the protected items first', 'pin_required');
  const jobs = []; const skipped = [];
  for (const f of files) {
    if (!(FORMATS[f.category] || []).includes(format)) { skipped.push({ id: f.id, name: f.name, reason: 'unsupported_format' }); continue; }
    let res2 = resolution;
    if (res2 && f.category === 'video' && f.width && f.height && !convertibleQualities(f.width, f.height).some((q) => q.label === res2)) res2 = null; // never upscale
    const j = await one(`insert into export_jobs (user_id, job_type, source_file_ids, target_format, target_quality, options, output_name)
        values ($1,'format_export',$2,$3,$4,$5,$6) returning *`,
      [u, [f.id], format, res2 ?? `${quality}%`, JSON.stringify({ quality, resolution: res2, bitrate, sampleRate, maxDimension }), `${f.name.replace(/\.[^.]+$/, '')}.${format}`]);
    enqueue(j.id); jobs.push(present(j));
  }
  if (!jobs.length) throw new HttpError(400, 'None of the selected files can be exported to this format', 'unsupported_format');
  await logActivity(u, 'export_start', 'file', null, null, { count: jobs.length, format });
  res.status(202).json({ jobs, skipped });
}));

/** ZIP export saved to storage (re-downloadable later from the Downloads & Exports center). */
jobsRouter.post('/exports/zip', ah(async (req, res) => {
  const u = uid(req);
  const b = req.body ?? {};
  let fileIds: string[] = []; let folderId: string | null = null; let albumId: string | null = null; let name = 'export';
  if (b.folderId) {
    if (!isUuid(b.folderId)) throw new HttpError(400, 'Invalid folderId');
    const f = await one('select name from folders where id=$1 and user_id=$2 and not is_deleted', [b.folderId, u]);
    if (!f) throw new HttpError(404, 'Folder not found');
    folderId = b.folderId; name = f.name;
  } else if (b.albumId) {
    if (!isUuid(b.albumId)) throw new HttpError(400, 'Invalid albumId');
    const a = await one('select title from albums where id=$1 and user_id=$2', [b.albumId, u]);
    if (!a) throw new HttpError(404, 'Album not found');
    albumId = b.albumId; name = a.title;
  } else {
    fileIds = uuidList(b.fileIds, 'fileIds');
    const c = await one('select count(*)::int as n from files where user_id=$1 and id = any($2::uuid[]) and not is_deleted', [u, fileIds]);
    if (!c.n) throw new HttpError(404, 'No files found');
    if ((await blockedAmong(req, u, fileIds)).size) throw new HttpError(423, 'Enter the PIN of the protected items first', 'pin_required');
    name = b.name ? str(b.name, 'name', { max: 100 }) : `MYSPACE-${new Date().toISOString().slice(0, 10)}`;
  }
  // PIN-protected files inside a folder/album that weren't opened with their PIN are left out of the archive.
  let excludeFileIds: string[] = [];
  if (folderId || albumId) {
    const r = folderId ? await folderEntries(u, folderId) : await albumEntries(u, albumId!);
    excludeFileIds = [...(await blockedAmong(req, u, r.entries.map((e) => e.fileId!).filter(Boolean)))];
  }
  const j = await one(`insert into export_jobs (user_id, job_type, source_file_ids, source_folder_id, source_album_id, target_format, output_name, options)
      values ($1,'zip_export',$2,$3,$4,'zip',$5,$6) returning *`, [u, fileIds, folderId, albumId, `${name}.zip`, JSON.stringify({ excludeFileIds })]);
  enqueue(j.id);
  await logActivity(u, 'zip_export_start', folderId ? 'folder' : albumId ? 'album' : 'file', folderId ?? albumId, name);
  res.status(202).json({ job: present(j) });
}));

/** Keep a copy of a finished export/render in My Files. */
jobsRouter.post('/jobs/:id/save', ah(async (req, res) => {
  const u = uid(req);
  const j = await one('select * from export_jobs where id=$1 and user_id=$2', [uuidParam(req), u]);
  if (!j) throw new HttpError(404, 'Job not found');
  if (j.status !== 'completed' || !j.output_blob_id) throw new HttpError(409, 'This job has no output yet');
  if (j.saved_file_id) {
    const f = await one('select * from files where id=$1 and user_id=$2 and not is_deleted', [j.saved_file_id, u]);
    if (f) return res.json({ file: presentFile(f), already: true });
  }
  const folderId = isUuid(req.body?.folderId) ? req.body.folderId : null;
  const tmp = await workPath(path.extname(j.output_name || ''));
  await fsp.copyFile(await storage.localPath(j.output_blob_id), tmp);
  const file = await ingestFile(u, tmp, j.output_name || 'export', j.output_mime || undefined, folderId);
  await query('update export_jobs set saved_file_id=$2 where id=$1', [j.id, file.id]);
  res.status(201).json({ file });
}));

jobsRouter.post('/jobs/:id/cancel', ah(async (req, res) => {
  const j = await cancelJob(uid(req), uuidParam(req));
  if (!j) throw new HttpError(404, 'Job not found');
  res.json({ job: j });
}));

jobsRouter.post('/jobs/:id/retry', ah(async (req, res) => {
  const u = uid(req);
  const j = await one('select * from export_jobs where id=$1 and user_id=$2', [uuidParam(req), u]);
  if (!j) throw new HttpError(404, 'Job not found');
  if (!['failed', 'canceled'].includes(j.status)) throw new HttpError(409, 'Only failed or canceled jobs can be retried');
  let renditionId: string | null = null;
  if (j.job_type === 'video_quality') {
    const f = await one('select * from files where id=$1 and user_id=$2 and not is_deleted', [j.source_file_ids[0], u]);
    if (!f) throw new HttpError(404, 'Source file no longer exists');
    const q = qualityByLabel(j.target_quality)!;
    const dims = targetDimensions(f.width, f.height, q.height);
    const busy = await one(`select 1 from media_renditions where file_id=$1 and quality_label=$2 and format=$3 and status in ('queued','processing','completed')`, [f.id, q.label, j.target_format]);
    if (busy) throw new HttpError(409, 'This quality already exists or is in progress', 'exists');
    renditionId = (await one(`insert into media_renditions (user_id, file_id, quality_label, format, width, height) values ($1,$2,$3,$4,$5,$6) returning id`,
      [u, f.id, q.label, j.target_format, dims.width, dims.height])).id;
  }
  const n = await one(`insert into export_jobs (user_id, job_type, source_file_ids, source_folder_id, source_album_id, rendition_id, target_format, target_quality, options, output_name)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
    [u, j.job_type, j.source_file_ids, j.source_folder_id, j.source_album_id, renditionId, j.target_format, j.target_quality, JSON.stringify(j.options || {}), j.output_name]);
  enqueue(n.id);
  res.status(202).json({ job: present(n) });
}));

jobsRouter.delete('/jobs/:id', ah(async (req, res) => {
  const j = await one('select * from export_jobs where id=$1 and user_id=$2', [uuidParam(req), uid(req)]);
  if (!j) throw new HttpError(404, 'Job not found');
  if (['queued', 'processing'].includes(j.status)) throw new HttpError(409, 'Cancel the job first');
  await query('delete from export_jobs where id=$1', [j.id]);
  // conversion outputs belong to the video's renditions; export outputs belong to the job
  if (j.job_type !== 'video_quality' && j.output_blob_id) await storage.remove([j.output_blob_id]);
  res.json({ ok: true });
}));

jobsRouter.post('/jobs/clear', ah(async (req, res) => {
  const rows = await query(`delete from export_jobs where user_id=$1 and status in ('completed','failed','canceled') returning job_type, output_blob_id`, [uid(req)]);
  await storage.remove(rows.filter((r) => r.job_type !== 'video_quality').map((r) => r.output_blob_id));
  res.json({ deleted: rows.length });
}));

jobsRouter.get('/jobs/:id/output', ah(async (req, res) => {
  const j = await one(`select * from export_jobs where id=$1 and user_id=$2 and status='completed'`, [uuidParam(req), uid(req)]);
  if (!j || !j.output_blob_id) throw new HttpError(404, 'Output not available');
  await sendBlob(req, res, { blobId: j.output_blob_id, name: j.output_name || 'export', mime: j.output_mime || 'application/octet-stream', download: req.query.download !== '0' });
}));
