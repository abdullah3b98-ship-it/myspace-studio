import { Router } from 'express';
import { one, query } from '../db/pool.js';
import { ah, HttpError, uuidParam } from '../lib/http.js';
import { requireAuth, uid } from '../middleware/auth.js';
import { sendBlob } from '../lib/serve.js';
import { QUALITIES, convertibleQualities, estimateBytes, qualityByLabel, sourceQualityLabel, targetDimensions } from '../lib/media.js';
import { enqueue } from '../lib/jobs.js';
import { storage } from '../lib/storage.js';
import { logActivity } from '../lib/activity.js';
import { assertContentAccess } from '../lib/locks.js';

export const mediaRouter = Router();
mediaRouter.use(requireAuth);

mediaRouter.get('/files/:id/content', ah(async (req, res) => {
  const f = await one('select * from files where id=$1 and user_id=$2', [uuidParam(req), uid(req)]);
  if (!f || !f.blob_id) throw new HttpError(404, 'File not found');
  await assertContentAccess(req, uid(req), f);
  await sendBlob(req, res, { blobId: f.blob_id, name: f.name, mime: f.mime_type, download: req.query.download === '1' });
}));

mediaRouter.get('/files/:id/thumb', ah(async (req, res) => {
  const f = await one('select id, folder_id, is_locked, lock_pin_hash, thumb_blob_id, name from files where id=$1 and user_id=$2', [uuidParam(req), uid(req)]);
  if (!f || !f.thumb_blob_id) throw new HttpError(404, 'No thumbnail');
  await assertContentAccess(req, uid(req), f);
  await sendBlob(req, res, { blobId: f.thumb_blob_id, name: 'thumb.jpg', mime: 'image/jpeg' });
}));

/** Quality options for a video: what exists right now vs. what can be converted (never above source). */
mediaRouter.get('/files/:id/qualities', ah(async (req, res) => {
  const f = await one('select * from files where id=$1 and user_id=$2 and not is_deleted', [uuidParam(req), uid(req)]);
  if (!f) throw new HttpError(404, 'File not found');
  if (f.category !== 'video') throw new HttpError(400, 'Not a video');
  await assertContentAccess(req, uid(req), f);
  const renditions = await query('select * from media_renditions where file_id=$1 and user_id=$2 order by created_at desc', [f.id, uid(req)]);
  const w = f.width, h = f.height;
  const duration = Number(f.duration_seconds) || 0;
  if (!w || !h) {
    return res.json({ source: { width: null, height: null, label: null, size: f.size_bytes, duration }, available: [{ kind: 'original', label: 'original', size: f.size_bytes }], convertible: [], renditions });
  }
  const completed = renditions.filter((r) => r.status === 'completed' && r.blob_id);
  const active = renditions.filter((r) => r.status === 'queued' || r.status === 'processing');
  const available = [
    { kind: 'original', label: sourceQualityLabel(w, h), width: w, height: h, size: f.size_bytes, format: f.mime_type.split('/')[1] || 'video' },
    ...completed.map((r) => ({ kind: 'rendition', id: r.id, label: r.quality_label, width: r.width, height: r.height, size: r.size_bytes, format: r.format })),
  ];
  const have = new Set(completed.map((r) => `${r.quality_label}:${r.format}`));
  const convertible = convertibleQualities(w, h).map((q) => {
    const dims = targetDimensions(w, h, q.height);
    const job = active.find((r) => r.quality_label === q.label);
    return {
      label: q.label, name: q.name, width: dims.width, height: dims.height,
      estimatedSize: estimateBytes(duration, q.kbps, f.bitrate),
      existsMp4: have.has(`${q.label}:mp4`),
      activeRenditionId: job?.id ?? null, activeProgress: job?.progress ?? null,
    };
  });
  res.json({ source: { width: w, height: h, label: sourceQualityLabel(w, h), size: f.size_bytes, duration, bitrate: f.bitrate, fps: f.fps }, available, convertible, all: QUALITIES.map((q) => q.label), renditions });
}));

mediaRouter.post('/files/:id/renditions', ah(async (req, res) => {
  const u = uid(req);
  const f = await one('select * from files where id=$1 and user_id=$2 and not is_deleted', [uuidParam(req), u]);
  if (!f) throw new HttpError(404, 'File not found');
  if (f.category !== 'video' || !f.width || !f.height) throw new HttpError(400, 'This file is not a readable video');
  await assertContentAccess(req, u, f);
  const q = qualityByLabel(String(req.body?.quality));
  if (!q) throw new HttpError(400, 'Unknown quality');
  if (!convertibleQualities(f.width, f.height).some((x) => x.label === q.label)) throw new HttpError(400, 'Quality must be lower than the source resolution (no upscaling)', 'quality_unavailable');
  const format = req.body?.format === 'webm' ? 'webm' : 'mp4';
  const dup = await one(`select * from media_renditions where file_id=$1 and user_id=$2 and quality_label=$3 and format=$4 and status in ('queued','processing','completed')`, [f.id, u, q.label, format]);
  if (dup) throw new HttpError(409, dup.status === 'completed' ? 'This quality already exists' : 'This conversion is already in progress', 'exists');
  const dims = targetDimensions(f.width, f.height, q.height);
  const r = await one(`insert into media_renditions (user_id, file_id, quality_label, format, width, height) values ($1,$2,$3,$4,$5,$6) returning *`, [u, f.id, q.label, format, dims.width, dims.height]);
  const job = await one(`insert into export_jobs (user_id, job_type, source_file_ids, rendition_id, target_format, target_quality, output_name)
      values ($1,'video_quality',$2,$3,$4,$5,$6) returning *`, [u, [f.id], r.id, format, q.label, `${f.name.replace(/\.[^.]+$/, '')} (${q.label}).${format}`]);
  enqueue(job.id);
  await logActivity(u, 'convert_start', 'file', f.id, f.name, { quality: q.label });
  res.status(202).json({ rendition: r, job });
}));

mediaRouter.get('/renditions/:id/content', ah(async (req, res) => {
  const r = await one(`select r.*, f.name, f.folder_id, f.lock_pin_hash, f.is_locked from media_renditions r join files f on f.id=r.file_id where r.id=$1 and r.user_id=$2 and r.status='completed'`, [uuidParam(req), uid(req)]);
  if (!r || !r.blob_id) throw new HttpError(404, 'Rendition not found');
  await assertContentAccess(req, uid(req), { id: r.file_id, folder_id: r.folder_id, lock_pin_hash: r.lock_pin_hash });
  await sendBlob(req, res, { blobId: r.blob_id, name: `${r.name.replace(/\.[^.]+$/, '')} (${r.quality_label}).${r.format}`, mime: `video/${r.format}`, download: req.query.download === '1' });
}));

mediaRouter.delete('/renditions/:id', ah(async (req, res) => {
  const r = await one(`select * from media_renditions where id=$1 and user_id=$2`, [uuidParam(req), uid(req)]);
  if (!r) throw new HttpError(404, 'Rendition not found');
  if (r.status === 'queued' || r.status === 'processing') throw new HttpError(409, 'Cancel the conversion first');
  await query('update export_jobs set output_blob_id=null where rendition_id=$1', [r.id]);
  await query('delete from media_renditions where id=$1', [r.id]);
  await storage.remove([r.blob_id]);
  res.json({ ok: true });
}));
