import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { one, query } from '../db/pool.js';
import { storage } from './storage.js';
import { categorize, guessMime } from './categorize.js';
import { probe, imageInfo, imageThumbnail, videoThumbnail, audioCover } from './media.js';
import { assertQuota } from './quota.js';
import { logActivity } from './activity.js';
import { HttpError } from './http.js';

export async function workPath(suffix = '') {
  await fsp.mkdir(config.tmpDir, { recursive: true });
  return path.join(config.tmpDir, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${suffix}`);
}

export async function assertFolder(userId: string, folderId: string | null | undefined) {
  if (!folderId) return null;
  const f = await one('select id from folders where id=$1 and user_id=$2 and not is_deleted', [folderId, userId]);
  if (!f) throw new HttpError(404, 'Folder not found');
  return folderId;
}

/**
 * Store an uploaded temp file: hash, probe metadata, thumbnail, persist blob, insert row.
 * The temp file is removed afterwards.
 */
export async function ingestFile(userId: string, tempPath: string, originalName: string, providedMime: string | undefined, folderId: string | null) {
  const thumbPath = await workPath('.jpg');
  try {
    const st = await fsp.stat(tempPath);
    if (st.size > config.maxUploadBytes) throw new HttpError(413, 'File is larger than the maximum upload size');
    await assertQuota(userId, st.size);
    await assertFolder(userId, folderId);
    const name = originalName.replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 200) || 'file';
    const mime = guessMime(name, providedMime);
    const category = categorize(name, mime);
    const meta: { width: number | null; height: number | null; duration: number | null; bitrate: number | null; fps: number | null } =
      { width: null, height: null, duration: null, bitrate: null, fps: null };
    let hasThumb = false;

    if (category === 'image' || category === 'gif') {
      try {
        const info = await imageInfo(tempPath);
        meta.width = info.width; meta.height = info.height;
        await imageThumbnail(tempPath, thumbPath); hasThumb = true;
      } catch { /* unsupported image codec — keep file without preview */ }
    } else if (category === 'video' || category === 'audio') {
      try {
        const p = await probe(tempPath);
        Object.assign(meta, { width: p.width, height: p.height, duration: p.duration, bitrate: p.bitrate, fps: p.fps });
        if (category === 'video' && p.hasVideo) { await videoThumbnail(tempPath, thumbPath, p.duration); hasThumb = true; }
        if (category === 'audio') hasThumb = await audioCover(tempPath, thumbPath);
      } catch { /* unreadable media — still stored */ }
    }

    const blob = await storage.putFile(userId, tempPath, 'file');
    let thumbId: string | null = null;
    if (hasThumb) {
      try { thumbId = (await storage.putFile(userId, thumbPath, 'thumb')).id; } catch { thumbId = null; }
    }
    const owner = await one<{ default_file_visibility: string }>('select default_file_visibility from users where id=$1', [userId]);
    const row = await one(
      `insert into files (user_id, folder_id, name, original_name, mime_type, category, size_bytes, blob_id, thumb_blob_id, sha256_hash,
        width, height, duration_seconds, bitrate, fps, is_public)
       values ($1,$2,$3,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning *`,
      [userId, folderId, name, mime, category, blob.size, blob.id, thumbId, blob.sha256,
        meta.width, meta.height, meta.duration, meta.bitrate, meta.fps, owner?.default_file_visibility === 'public']);
    const dup = await one<{ n: number }>('select count(*)::int as n from files where user_id=$1 and sha256_hash=$2 and id<>$3 and not is_deleted', [userId, blob.sha256, row.id]);
    await logActivity(userId, 'upload', 'file', row.id, name, { size: blob.size, category });
    return { ...presentFile(row), duplicate_count: dup?.n ?? 0 };
  } finally {
    await fsp.rm(tempPath, { force: true });
    await fsp.rm(thumbPath, { force: true });
  }
}

export function presentFile(row: any) {
  if (!row) return row;
  const { blob_id, thumb_blob_id, lock_pin_hash, ...rest } = row;
  return { ...rest, is_locked: !!row.is_locked, has_pin: !!lock_pin_hash, has_thumb: !!thumb_blob_id, duration_seconds: row.duration_seconds == null ? null : Number(row.duration_seconds), fps: row.fps == null ? null : Number(row.fps) };
}

export async function filesWithTags(userId: string, where: string, params: unknown[]) {
  const rows = await query(
    `select f.*, coalesce(array_agg(ft.tag_id) filter (where ft.tag_id is not null), '{}') as tag_ids
     from files f left join file_tags ft on ft.file_id=f.id
     where f.user_id=$1 and ${where}
     group by f.id order by f.created_at desc`, [userId, ...params]);
  return rows.map(presentFile);
}
