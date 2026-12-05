import fsp from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { one, query } from '../db/pool.js';
import { storage } from './storage.js';
import { workPath } from './ingest.js';
import { transcodeVideo, convertAudio, convertImage, probe, qualityByLabel, AbortError, type ImageFormat, type AudioFormat } from './media.js';
import { writeZip } from './zip.js';
import { filesEntries, folderEntries, albumEntries } from './collect.js';
import { assertQuota } from './quota.js';
import { logActivity } from './activity.js';
import { customVideo, editVideo, renderSlidesVideo, type SlideRenderInput } from './studio/ffmpeg.js';
import { ingestFile } from './ingest.js';

const queue: string[] = [];
const running = new Map<string, { controller: AbortController; userId: string }>();
let active = 0;

export function enqueue(jobId: string) {
  queue.push(jobId);
  setImmediate(pump);
}

function pump() {
  while (active < config.jobConcurrency && queue.length) {
    const id = queue.shift()!;
    active++;
    runJob(id).catch((e) => console.error('[jobs] crash', e)).finally(() => { active--; setImmediate(pump); });
  }
}

export function isRunning(jobId: string) { return running.has(jobId); }

export async function cancelJob(userId: string, jobId: string) {
  const job = await one('select id, status, rendition_id from export_jobs where id=$1 and user_id=$2', [jobId, userId]);
  if (!job) return null;
  if (!['queued', 'processing'].includes(job.status)) return job;
  const qi = queue.indexOf(jobId);
  if (qi >= 0) queue.splice(qi, 1);
  running.get(jobId)?.controller.abort();
  await markCanceled(jobId, job.rendition_id);
  return { ...job, status: 'canceled' };
}

async function markCanceled(jobId: string, renditionId: string | null) {
  await query(`update export_jobs set status='canceled', completed_at=now(), error_message=null where id=$1 and status in ('queued','processing')`, [jobId]);
  if (renditionId) await query(`update media_renditions set status='canceled', completed_at=now() where id=$1 and status in ('queued','processing')`, [renditionId]);
}

export function cancelUserJobs(userId: string) {
  for (const [id, r] of running) if (r.userId === userId) r.controller.abort();
}

function progressWriter(jobId: string, renditionId: string | null) {
  let last = 0; let lastPct = -1;
  return (pct: number) => {
    const now = Date.now();
    if (pct === lastPct || (now - last < 800 && pct < 100)) return;
    last = now; lastPct = pct;
    query(`update export_jobs set progress=$2 where id=$1 and status='processing'`, [jobId, pct]).catch(() => {});
    if (renditionId) query(`update media_renditions set progress=$2 where id=$1 and status='processing'`, [renditionId, pct]).catch(() => {});
  };
}

const baseName = (n: string) => n.replace(/\.[^.]+$/, '') || 'file';
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', zip: 'application/zip' };

async function runJob(jobId: string) {
  const job = await one('select * from export_jobs where id=$1', [jobId]);
  if (!job || job.status !== 'queued') return;
  const controller = new AbortController();
  running.set(jobId, { controller, userId: job.user_id });
  await query(`update export_jobs set status='processing', started_at=now(), progress=0 where id=$1`, [jobId]);
  if (job.rendition_id) await query(`update media_renditions set status='processing', progress=0 where id=$1`, [job.rendition_id]);
  const onProgress = progressWriter(jobId, job.rendition_id);
  const out = await workPath();
  await fsp.mkdir(out, { recursive: true });
  try {
    const result = await process(job, out, onProgress, controller.signal);
    if (controller.signal.aborted) throw new AbortError();
    const st = await fsp.stat(result.file);
    await assertQuota(job.user_id, st.size);
    const blob = await storage.putFile(job.user_id, result.file, job.job_type === 'video_quality' ? 'rendition' : 'export');
    if (controller.signal.aborted) { await storage.remove([blob.id]); throw new AbortError(); }
    let savedFileId: string | null = null; let saveError: string | null = null;
    if (job.options?.saveToFiles) {
      // also keep a copy in My Files (studio renders)
      try {
        const copy = await workPath(path.extname(result.name));
        await fsp.copyFile(result.file, copy);
        const saved = await ingestFile(job.user_id, copy, result.name, result.mime, job.options.folderId ?? null);
        savedFileId = saved.id;
      } catch (e) {
        console.error('[jobs] save to files failed', jobId, (e as Error).message);
        saveError = `Rendered, but saving to My Files failed: ${(e as Error).message}`.slice(0, 500);
      }
    }
    await query(`update export_jobs set status='completed', progress=100, output_name=$2, output_mime=$3, output_size_bytes=$4, output_blob_id=$5, saved_file_id=$6, error_message=$7, completed_at=now() where id=$1`,
      [jobId, result.name, result.mime, blob.size, blob.id, savedFileId, saveError]);
    if (job.rendition_id) {
      await query(`update media_renditions set status='completed', progress=100, size_bytes=$2, blob_id=$3, width=$4, height=$5, completed_at=now() where id=$1`,
        [job.rendition_id, blob.size, blob.id, result.width ?? null, result.height ?? null]);
    }
    await logActivity(job.user_id, job.job_type === 'video_quality' ? 'convert' : 'export', 'job', jobId, result.name, { size: blob.size, format: job.target_format, quality: job.target_quality });
  } catch (e) {
    const canceled = e instanceof AbortError || controller.signal.aborted;
    if (canceled) await markCanceled(jobId, job.rendition_id);
    else {
      const msg = ((e as Error).message || 'Processing failed').slice(0, 500);
      console.error('[jobs] failed', jobId, msg);
      await query(`update export_jobs set status='failed', error_message=$2, completed_at=now() where id=$1`, [jobId, msg]).catch(() => {});
      if (job.rendition_id) await query(`update media_renditions set status='failed', error_message=$2, completed_at=now() where id=$1`, [job.rendition_id, msg]).catch(() => {});
    }
  } finally {
    running.delete(jobId);
    await fsp.rm(out, { force: true, recursive: true });
    if (job.job_type === 'slides_video' && job.options?.assetsDir && String(job.options.assetsDir).startsWith(config.tmpDir)) {
      await fsp.rm(job.options.assetsDir, { force: true, recursive: true }).catch(() => {});
    }
  }
}

interface Result { file: string; name: string; mime: string; width?: number | null; height?: number | null }

async function sourceFile(userId: string, fileId: string) {
  const f = await one('select * from files where id=$1 and user_id=$2 and not is_deleted', [fileId, userId]);
  if (!f || !f.blob_id) throw new Error('Source file not found (it may have been deleted)');
  return f;
}

async function process(job: any, out: string, onProgress: (p: number) => void, signal: AbortSignal): Promise<Result> {
  const opts = job.options || {};
  if (job.job_type === 'video_quality') {
    const f = await sourceFile(job.user_id, job.source_file_ids[0]);
    const q = qualityByLabel(job.target_quality);
    if (!q) throw new Error('Unknown quality');
    const input = await storage.localPath(f.blob_id);
    const format = job.target_format === 'webm' ? 'webm' : 'mp4';
    const file = `${out}/output.${format}`;
    await transcodeVideo({ input, output: file, format, targetShort: q.height, srcWidth: f.width, srcHeight: f.height, duration: Number(f.duration_seconds) || null, maxKbps: q.kbps, quality: 75, onProgress, signal });
    const p = await probe(file);
    return { file, name: `${baseName(f.name)} (${q.label}).${format}`, mime: MIME[format], width: p.width, height: p.height };
  }
  if (job.job_type === 'format_export') {
    const f = await sourceFile(job.user_id, job.source_file_ids[0]);
    const input = await storage.localPath(f.blob_id);
    const fmt = String(job.target_format);
    const quality = Number(opts.quality) || 85;
    const file = `${out}/output.${fmt}`;
    if (['png', 'jpg', 'webp'].includes(fmt)) {
      onProgress(10);
      const r = await convertImage({ input, output: file, format: fmt as ImageFormat, quality, maxDimension: Number(opts.maxDimension) || undefined });
      onProgress(100);
      return { file, name: `${baseName(f.name)}.${fmt}`, mime: MIME[fmt], width: r.width, height: r.height };
    }
    if (fmt === 'mp4' || fmt === 'webm') {
      const target = opts.resolution ? qualityByLabel(String(opts.resolution)) : undefined;
      const s = f.width && f.height ? Math.min(f.width, f.height) : 0;
      const targetShort = target && s && target.height < s ? target.height : undefined;
      await transcodeVideo({ input, output: file, format: fmt, targetShort, srcWidth: f.width, srcHeight: f.height, duration: Number(f.duration_seconds) || null, quality, onProgress, signal });
      const p = await probe(file);
      return { file, name: `${baseName(f.name)}${targetShort ? ` (${targetShort}p)` : ''}.${fmt}`, mime: MIME[fmt], width: p.width, height: p.height };
    }
    if (['mp3', 'wav', 'flac'].includes(fmt)) {
      await convertAudio({ input, output: file, format: fmt as AudioFormat, bitrateKbps: Number(opts.bitrate) || undefined, sampleRate: Number(opts.sampleRate) || undefined, duration: Number(f.duration_seconds) || null, onProgress, signal });
      return { file, name: `${baseName(f.name)}.${fmt}`, mime: MIME[fmt] };
    }
    throw new Error('Unsupported export format');
  }
  if (job.job_type === 'zip_export') {
    let name = job.output_name || 'export';
    let entries;
    if (job.source_folder_id) ({ name, entries } = await folderEntries(job.user_id, job.source_folder_id));
    else if (job.source_album_id) ({ name, entries } = await albumEntries(job.user_id, job.source_album_id));
    else entries = await filesEntries(job.user_id, job.source_file_ids);
    const excluded = new Set<string>(Array.isArray(opts.excludeFileIds) ? opts.excludeFileIds : []);
    entries = entries.filter((e) => !e.fileId || !excluded.has(e.fileId));
    const file = `${out}/output.zip`;
    await writeZip(entries, fs.createWriteStream(file), { signal, onEntry: (d, t) => onProgress(Math.min(99, Math.floor((d / t) * 100))) });
    return { file, name: `${path.basename(baseName(name)) || 'export'}.zip`, mime: MIME.zip };
  }
  if (job.job_type === 'video_custom') {
    const f = await sourceFile(job.user_id, job.source_file_ids[0]);
    const input = await storage.localPath(f.blob_id);
    const o = opts.custom;
    const file = `${out}/output.${o.format}`;
    await customVideo(input, file, o, Number(f.duration_seconds) || null, onProgress, signal);
    const p = await probe(file);
    return { file, name: job.output_name || `${baseName(f.name)} (${p.width}x${p.height}).${o.format}`, mime: MIME[o.format], width: p.width, height: p.height };
  }
  if (job.job_type === 'video_edit') {
    const o = opts.edit;
    const main = await sourceFile(job.user_id, job.source_file_ids[0]);
    const appends: string[] = [];
    for (const id of o.appendFileIds || []) appends.push(await storage.localPath((await sourceFile(job.user_id, id)).blob_id));
    const music = o.musicFileId ? await storage.localPath((await sourceFile(job.user_id, o.musicFileId)).blob_id) : null;
    const watermark = o.watermarkFileId ? await storage.localPath((await sourceFile(job.user_id, o.watermarkFileId)).blob_id) : null;
    const file = `${out}/output.${o.format}`;
    await editVideo({ main: await storage.localPath(main.blob_id), appends, music, watermark }, o, out, file, onProgress, signal);
    const p = await probe(file);
    return { file, name: job.output_name || `${baseName(main.name)} (edited).${o.format}`, mime: MIME[o.format], width: p.width, height: p.height };
  }
  if (job.job_type === 'slides_video') {
    const dir = String(opts.assetsDir || '');
    if (!dir.startsWith(config.tmpDir) || !fs.existsSync(dir)) throw new Error('Slide images are no longer available — please export again');
    const slides: SlideRenderInput[] = [];
    for (const s of opts.slides || []) {
      const media: SlideRenderInput['media'] = [];
      for (const el of s.media || []) {
        const f = await sourceFile(job.user_id, el.fileId);
        const pth = await storage.localPath(f.blob_id);
        const pr = await probe(pth).catch(() => null);
        if (!pr) continue;
        media.push({ ...el, path: pth, hasAudio: pr.hasAudio, hasVideo: pr.hasVideo, srcDuration: pr.duration });
      }
      slides.push({ image: path.join(dir, path.basename(String(s.image))), duration: Number(s.duration) || 5, transition: s.transition || 'none', media });
    }
    const file = `${out}/output.mp4`;
    const r = await renderSlidesVideo(slides, out, file, { height: opts.height === 1080 ? 1080 : 720 }, onProgress, signal);
    return { file, name: job.output_name || 'presentation.mp4', mime: MIME.mp4, width: r.width, height: r.height };
  }
  throw new Error('Unknown job type');
}
