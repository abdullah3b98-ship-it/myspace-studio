import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { config } from '../config.js';
import { one, query } from '../db/pool.js';
import { ah, HttpError, uuidParam, isUuid, contentDisposition, str } from '../lib/http.js';
import { requireAuth, uid } from '../middleware/auth.js';
import { storage } from '../lib/storage.js';
import { ingestFile, workPath, assertFolder } from '../lib/ingest.js';
import { enqueue } from '../lib/jobs.js';
import { logActivity } from '../lib/activity.js';
import { assertContentAccess, blockedAmong } from '../lib/locks.js';
import { writeZip } from '../lib/zip.js';
import { buildDocx, type MediaLoader } from '../lib/studio/docx.js';
import { buildPptx } from '../lib/studio/pptx.js';
import { buildHtml } from '../lib/studio/html.js';
import { normalizeCustomVideo, normalizeEdit } from '../lib/studio/ffmpeg.js';
import type { DocContent, SlidesContent, SlideElement } from '../lib/studio/types.js';

export const studioRouter = Router();
studioRouter.use(requireAuth);

const MAX_CONTENT_BYTES = 8 * 1024 * 1024;
const KINDS = ['doc', 'slides'] as const;
const safeName = (s: string, d: string) => (s || d).replace(/[\\/\u0000-\u001f:*?"<>|]/g, '_').trim().slice(0, 120) || d;

fs.mkdirSync(config.tmpDir, { recursive: true });
const imagesUpload = multer({ dest: config.tmpDir, limits: { fileSize: 40 * 1024 * 1024, files: 300 } });

function contentOf(v: unknown) {
  if (v === undefined) return undefined;
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'content_json must be an object');
  const s = JSON.stringify(v);
  if (Buffer.byteLength(s) > MAX_CONTENT_BYTES) throw new HttpError(413, 'Project is too large (max 8 MB of content — insert media from My Files instead of pasting it)', 'too_large');
  return s;
}

/** Media loader scoped to the user (and to PIN grants of this request). */
function mediaLoader(req: Request, u: string): MediaLoader {
  return async (fileId) => {
    if (!isUuid(fileId)) return null;
    const f = await one('select * from files where id=$1 and user_id=$2 and not is_deleted', [fileId, u]);
    if (!f?.blob_id) return null;
    try { await assertContentAccess(req, u, f); } catch { return null; }
    return { path: await storage.localPath(f.blob_id), name: f.name, category: f.category, mime: f.mime_type };
  };
}
const posterLoader = (u: string) => async (fileId: string) => {
  const f = await one('select thumb_blob_id from files where id=$1 and user_id=$2', [fileId, u]);
  if (!f?.thumb_blob_id) return null;
  return fsp.readFile(await storage.localPath(f.thumb_blob_id));
};

async function project(u: string, id: string) {
  const p = await one('select * from studio_projects where id=$1 and user_id=$2', [id, u]);
  if (!p) throw new HttpError(404, 'Project not found');
  return p;
}

/** Either stream the generated file, or store it in My Files (`?save=1` / body.save). */
async function deliver(req: Request, res: Response, u: string, data: Buffer | string, name: string, mime: string, extra: Record<string, unknown> = {}) {
  const save = req.query.save === '1' || req.body?.save === true || req.body?.save === 'true' || req.body?.save === '1';
  if (save) {
    const tmp = await workPath(path.extname(name));
    if (typeof data === 'string') await fsp.copyFile(data, tmp); else await fsp.writeFile(tmp, data);
    const folderId = isUuid(req.body?.folderId) ? req.body.folderId : null;
    await assertFolder(u, folderId);
    const file = await ingestFile(u, tmp, name, mime, folderId);
    await logActivity(u, 'studio_save', 'file', file.id, name);
    return res.status(201).json({ file, ...extra });
  }
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', contentDisposition(name));
  res.setHeader('Cache-Control', 'no-store');
  if (Object.keys(extra).length) res.setHeader('X-Studio-Info', encodeURIComponent(JSON.stringify(extra)));
  if (typeof data === 'string') return res.sendFile(data);
  res.end(data);
}

// ---------- projects CRUD ----------
studioRouter.get('/studio/projects', ah(async (req, res) => {
  const kind = KINDS.includes(req.query.kind as any) ? String(req.query.kind) : null;
  const rows = await query(`select id, kind, title, is_locked, created_at, updated_at, octet_length(content_json::text) as size_bytes,
      case when kind='slides' then jsonb_array_length(coalesce(content_json->'slides','[]'::jsonb)) else null end as slide_count
      from studio_projects where user_id=$1 ${kind ? 'and kind=$2' : ''} order by updated_at desc limit 500`, kind ? [uid(req), kind] : [uid(req)]);
  res.json({ projects: rows });
}));

studioRouter.get('/studio/projects/:id', ah(async (req, res) => {
  res.json({ project: await project(uid(req), uuidParam(req)) });
}));

studioRouter.post('/studio/projects', ah(async (req, res) => {
  const u = uid(req);
  const kind = req.body?.kind;
  if (!KINDS.includes(kind)) throw new HttpError(400, 'kind must be "doc" or "slides"');
  const title = str(req.body?.title ?? '', 'title', { min: 0, max: 200, optional: true }) || (kind === 'doc' ? 'Untitled document' : 'Untitled presentation');
  const content = contentOf(req.body?.content_json ?? (kind === 'doc' ? { version: 1, html: '', dir: 'rtl' } : { version: 1, dir: 'rtl', slides: [] }));
  const p = await one('insert into studio_projects (user_id, kind, title, content_json) values ($1,$2,$3,$4) returning *', [u, kind, title, content]);
  await logActivity(u, 'studio_create', 'studio_project', p.id, title, { kind });
  res.status(201).json({ project: p });
}));

studioRouter.patch('/studio/projects/:id', ah(async (req, res) => {
  const u = uid(req); const id = uuidParam(req);
  const cur = await project(u, id);
  const b = req.body ?? {};
  const unlocking = b.is_locked === false;
  if (cur.is_locked && !unlocking && (b.title !== undefined || b.content_json !== undefined)) throw new HttpError(423, 'This project is locked — unlock it to edit', 'locked');
  const sets: string[] = []; const vals: unknown[] = [id, u];
  const add = (c: string, v: unknown) => { vals.push(v); sets.push(`${c}=$${vals.length}`); };
  if (b.title !== undefined) add('title', str(b.title, 'title', { min: 0, max: 200, optional: true }) || cur.title);
  if (b.content_json !== undefined) add('content_json', contentOf(b.content_json));
  if (b.is_locked !== undefined) add('is_locked', !!b.is_locked);
  if (!sets.length) throw new HttpError(400, 'Nothing to update');
  // optimistic concurrency: the client sends the updated_at it last saw
  if (b.baseUpdatedAt && new Date(b.baseUpdatedAt).getTime() < new Date(cur.updated_at).getTime() - 1 && b.force !== true) {
    throw new HttpError(409, 'This project was changed in another tab — reload to get the latest version', 'stale');
  }
  const p = await one(`update studio_projects set ${sets.join(', ')}, updated_at=now() where id=$1 and user_id=$2 returning *`, vals);
  res.json({ project: p });
}));

studioRouter.post('/studio/projects/:id/duplicate', ah(async (req, res) => {
  const u = uid(req);
  const cur = await project(u, uuidParam(req));
  const p = await one('insert into studio_projects (user_id, kind, title, content_json) values ($1,$2,$3,$4) returning *', [u, cur.kind, `${cur.title} (copy)`.slice(0, 200), JSON.stringify(cur.content_json)]);
  res.status(201).json({ project: p });
}));

studioRouter.delete('/studio/projects/:id', ah(async (req, res) => {
  const u = uid(req);
  const cur = await project(u, uuidParam(req));
  if (cur.is_locked) throw new HttpError(423, 'This project is locked — unlock it first', 'locked');
  await query('delete from studio_projects where id=$1 and user_id=$2', [cur.id, u]);
  await logActivity(u, 'studio_delete', 'studio_project', cur.id, cur.title, { kind: cur.kind });
  res.json({ ok: true });
}));

// ---------- server-side document exports ----------
studioRouter.post('/studio/projects/:id/export/:format', ah(async (req, res) => {
  const u = uid(req);
  const p = await project(u, uuidParam(req));
  const format = String(req.params.format);
  const base = safeName(p.title, p.kind === 'doc' ? 'document' : 'presentation');
  if (p.kind === 'doc' && format === 'docx') {
    const buf = await buildDocx(p.content_json as DocContent, p.title, mediaLoader(req, u));
    await logActivity(u, 'studio_export', 'studio_project', p.id, p.title, { format });
    return deliver(req, res, u, buf, `${base}.docx`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  }
  if (p.kind === 'doc' && format === 'html') {
    const r = await buildHtml(p.content_json as DocContent, p.title, mediaLoader(req, u));
    await logActivity(u, 'studio_export', 'studio_project', p.id, p.title, { format });
    return deliver(req, res, u, Buffer.from(r.html), `${base}.html`, 'text/html', r.skippedMedia.length ? { skippedMedia: r.skippedMedia } : {});
  }
  if (p.kind === 'slides' && format === 'pptx') {
    const r = await buildPptx(p.content_json as SlidesContent, p.title, mediaLoader(req, u), posterLoader(u));
    await logActivity(u, 'studio_export', 'studio_project', p.id, p.title, { format });
    return deliver(req, res, u, r.buffer, `${base}.pptx`, 'application/vnd.openxmlformats-officedocument.presentationml.presentation', r.skippedMedia.length ? { skippedMedia: r.skippedMedia } : {});
  }
  throw new HttpError(400, 'Unsupported export format for this project');
}));

/** Pages/slides rasterised in the browser → multi-page PDF, ZIP of images, or a single image. */
studioRouter.post('/studio/export/images', imagesUpload.array('images', 300), ah(async (req, res) => {
  const u = uid(req);
  const files = (req.files as Express.Multer.File[]) || [];
  const cleanup = () => Promise.all(files.map((f) => fsp.rm(f.path, { force: true })));
  try {
    if (!files.length) throw new HttpError(400, 'No images received');
    const format = String(req.body?.format || 'pdf');
    const name = safeName(String(req.body?.name || ''), 'export');
    // validate every upload really is an image
    const metas = [];
    for (const f of files) {
      try { metas.push(await sharp(f.path).metadata()); } catch { throw new HttpError(400, 'One of the pages is not a valid image'); }
    }
    if (format === 'pdf') {
      const pdf = await PDFDocument.create();
      pdf.setTitle(name); pdf.setCreator('MYSPACE STUDIO'); pdf.setProducer('MYSPACE STUDIO');
      const pageW = Number(req.body?.pageWidthPt) || 0; // 0 → page = image aspect at 72dpi/2
      for (const [i, f] of files.entries()) {
        const m = metas[i];
        const jpg = await sharp(f.path).flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toBuffer();
        const img = await pdf.embedJpg(jpg);
        const w = pageW || (m.width || img.width) * 0.5;
        const h = (img.height / img.width) * w;
        const page = pdf.addPage([w, h]);
        page.drawImage(img, { x: 0, y: 0, width: w, height: h });
      }
      const buf = Buffer.from(await pdf.save());
      return await deliver(req, res, u, buf, `${name}.pdf`, 'application/pdf');
    }
    if (format === 'zip') {
      const ext = req.body?.imageFormat === 'jpg' ? 'jpg' : 'png';
      const parts: string[] = [];
      for (const [i, f] of files.entries()) {
        const out = `${f.path}.${ext}`;
        if (ext === 'jpg') await sharp(f.path).flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toFile(out);
        else await sharp(f.path).png().toFile(out);
        parts.push(out);
        void i;
      }
      const zipPath = await workPath('.zip');
      try {
        await writeZip(parts.map((p, i) => ({ name: `${name}-${String(i + 1).padStart(2, '0')}.${ext}`, source: async () => p })), fs.createWriteStream(zipPath));
        const data = await fsp.readFile(zipPath);
        return await deliver(req, res, u, data, `${name}.zip`, 'application/zip');
      } finally {
        await fsp.rm(zipPath, { force: true });
        await Promise.all(parts.map((p) => fsp.rm(p, { force: true })));
      }
    }
    if (format === 'png' || format === 'jpg' || format === 'webp') {
      const q = Math.max(10, Math.min(100, Number(req.body?.quality) || 92));
      let img = sharp(files[0].path);
      if (format === 'jpg') img = img.flatten({ background: '#ffffff' }).jpeg({ quality: q });
      else if (format === 'webp') img = img.webp({ quality: q });
      else img = img.png();
      const buf = await img.toBuffer();
      return await deliver(req, res, u, buf, `${name}.${format}`, format === 'jpg' ? 'image/jpeg' : `image/${format}`);
    }
    throw new HttpError(400, 'format must be pdf, zip, png, jpg or webp');
  } finally {
    await cleanup();
  }
}));

// ---------- FFmpeg renders (background jobs) ----------
const presentJob = (j: any) => { const { output_blob_id, ...rest } = j; return { ...rest, has_output: !!output_blob_id }; };

async function ownedVideo(req: Request, u: string, id: unknown, categories = ['video']) {
  if (!isUuid(id)) throw new HttpError(400, 'Invalid file id');
  const f = await one('select * from files where id=$1 and user_id=$2 and not is_deleted', [id, u]);
  if (!f || !f.blob_id) throw new HttpError(404, 'File not found');
  if (!categories.includes(f.category)) throw new HttpError(400, `File "${f.name}" has the wrong type for this step`);
  await assertContentAccess(req, u, f);
  return f;
}

/** Download a video at ANY custom size / bitrate / CRF / FPS / format. */
studioRouter.post('/files/:id/custom-export', ah(async (req, res) => {
  const u = uid(req);
  const f = await ownedVideo(req, u, req.params.id);
  const o = normalizeCustomVideo(req.body ?? {});
  const label = [o.width || o.height ? `${o.width ?? 'auto'}x${o.height ?? 'auto'}` : 'source', o.fps ? `${o.fps}fps` : '', o.crf != null ? `crf${o.crf}` : '', o.bitrateKbps ? `${o.bitrateKbps}k` : ''].filter(Boolean).join(' ');
  const j = await one(`insert into export_jobs (user_id, job_type, source_file_ids, target_format, target_quality, options, output_name)
      values ($1,'video_custom',$2,$3,$4,$5,$6) returning *`,
    [u, [f.id], o.format, label.slice(0, 60), JSON.stringify({ custom: o, saveToFiles: !!req.body?.saveToFiles }), `${f.name.replace(/\.[^.]+$/, '')} (${label}).${o.format}`]);
  enqueue(j.id);
  await logActivity(u, 'export_start', 'file', f.id, f.name, { custom: label });
  res.status(202).json({ job: presentJob(j) });
}));

/** Video editor render. */
studioRouter.post('/studio/video/render', ah(async (req, res) => {
  const u = uid(req);
  const b = req.body ?? {};
  const main = await ownedVideo(req, u, b.fileId);
  const o = normalizeEdit(b);
  for (const id of o.appendFileIds) await ownedVideo(req, u, id);
  if (o.musicFileId) await ownedVideo(req, u, o.musicFileId, ['audio', 'video']);
  if (o.watermarkFileId) await ownedVideo(req, u, o.watermarkFileId, ['image']);
  const name = b.name ? `${safeName(String(b.name), 'video')}.${o.format}` : `${main.name.replace(/\.[^.]+$/, '')} (edited).${o.format}`;
  const j = await one(`insert into export_jobs (user_id, job_type, source_file_ids, target_format, target_quality, options, output_name)
      values ($1,'video_edit',$2,$3,$4,$5,$6) returning *`,
    [u, [main.id, ...o.appendFileIds], o.format, `${o.quality}%`, JSON.stringify({ edit: o, saveToFiles: b.saveToFiles !== false }), name]);
  enqueue(j.id);
  await logActivity(u, 'video_edit_start', 'file', main.id, main.name);
  res.status(202).json({ job: presentJob(j) });
}));

/** Slides → MP4: the browser sends one PNG per slide (static content) + a manifest of video/audio elements. */
studioRouter.post('/studio/projects/:id/render-video', imagesUpload.array('slides', 300), ah(async (req, res) => {
  const u = uid(req);
  const files = (req.files as Express.Multer.File[]) || [];
  let keep = false;
  const dir = await workPath('-slides');
  try {
    const p = await project(u, uuidParam(req));
    if (p.kind !== 'slides') throw new HttpError(400, 'Not a presentation');
    let manifest: any;
    try { manifest = JSON.parse(String(req.body?.manifest || '{}')); } catch { throw new HttpError(400, 'Invalid manifest'); }
    const slides = Array.isArray(manifest.slides) ? manifest.slides : [];
    if (!slides.length || slides.length !== files.length) throw new HttpError(400, 'Send one image per slide');
    await fsp.mkdir(dir, { recursive: true });
    const out = [];
    const mediaIds: string[] = [];
    for (const [i, s] of slides.entries()) {
      const img = path.join(dir, `slide-${String(i).padStart(3, '0')}.png`);
      try { await sharp(files[i].path).png().toFile(img); } catch { throw new HttpError(400, `Slide ${i + 1} image is invalid`); }
      const media = (Array.isArray(s.media) ? s.media : []).slice(0, 12).filter((m: SlideElement) => (m.type === 'video' || m.type === 'audio') && isUuid(m.fileId)).map((m: SlideElement) => ({
        id: String(m.id || ''), type: m.type, fileId: m.fileId, x: +m.x || 0, y: +m.y || 0, w: Math.max(2, +m.w || 2), h: Math.max(2, +m.h || 2),
        rotation: +(m.rotation || 0), opacity: m.opacity == null ? 1 : +m.opacity, fit: m.fit === 'cover' ? 'cover' : 'contain',
        playbackTrigger: ['auto', 'delay', 'on_click'].includes(String(m.playbackTrigger)) ? m.playbackTrigger : 'auto',
        delaySec: Math.max(0, +(m.delaySec || 0)), repeatMode: ['once', 'infinite', 'count'].includes(String(m.repeatMode)) ? m.repeatMode : (m.loop ? 'infinite' : 'once'),
        repeatCount: Math.max(1, Math.min(100, Math.round(+(m.repeatCount || 1)))), loop: !!m.loop, muted: !!m.muted,
        volume: m.volume == null ? 1 : Math.max(0, Math.min(2, +m.volume)), startTimeSec: Math.max(0, +(m.startTimeSec || 0)),
        endTimeSec: m.endTimeSec == null || m.endTimeSec === ('' as any) ? null : Math.max(0, +m.endTimeSec),
      }));
      mediaIds.push(...media.map((m: any) => m.fileId));
      out.push({ image: path.basename(img), duration: Math.max(0.5, Math.min(600, +s.duration || 5)), transition: ['none', 'fade', 'slide', 'zoom'].includes(s.transition) ? s.transition : 'none', media });
    }
    if (mediaIds.length) {
      const own = await query<{ id: string }>('select id from files where user_id=$1 and id = any($2::uuid[]) and not is_deleted', [u, [...new Set(mediaIds)]]);
      if (own.length !== new Set(mediaIds).size) throw new HttpError(404, 'A video/audio used in the slides no longer exists');
      if ((await blockedAmong(req, u, [...new Set(mediaIds)])).size) throw new HttpError(423, 'Enter the PIN of the protected media first', 'pin_required');
    }
    const name = `${safeName(p.title, 'presentation')}.mp4`;
    const j = await one(`insert into export_jobs (user_id, job_type, source_file_ids, target_format, target_quality, options, output_name)
        values ($1,'slides_video',$2,'mp4',$3,$4,$5) returning *`,
      [u, [...new Set(mediaIds)], manifest.height === 1080 ? '1080p' : '720p',
        JSON.stringify({ assetsDir: dir, slides: out, height: manifest.height === 1080 ? 1080 : 720, projectId: p.id, saveToFiles: !!manifest.saveToFiles }), name]);
    keep = true;
    enqueue(j.id);
    await logActivity(u, 'slides_video_start', 'studio_project', p.id, p.title, { slides: out.length });
    res.status(202).json({ job: presentJob(j) });
  } finally {
    await Promise.all(files.map((f) => fsp.rm(f.path, { force: true })));
    if (!keep) await fsp.rm(dir, { force: true, recursive: true });
  }
}));
