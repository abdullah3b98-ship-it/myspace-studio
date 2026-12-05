import { Router } from 'express';
import { one, query } from '../db/pool.js';
import { ah, HttpError, uuidParam, isUuid } from '../lib/http.js';
import { sendBlob } from '../lib/serve.js';
import { presentFile } from '../lib/ingest.js';
import { pinProtected, folderLocks, lockState } from '../lib/locks.js';

export const publicRouter = Router();

const TOKEN_RE = /^[A-Za-z0-9_-]{8,64}$/;
const tok = (v: unknown) => { if (typeof v !== 'string' || !TOKEN_RE.test(v)) throw new HttpError(404, 'Link not found'); return v; };

const PUBLIC_FILE_COLS = 'id, name, mime_type, category, size_bytes, width, height, duration_seconds, created_at, thumb_blob_id, blob_id';
const pub = (f: any) => { const p = presentFile(f); delete p.sha256_hash; delete p.notes; delete p.user_id; delete p.folder_id; delete p.is_locked; delete p.has_pin; return p; };

/** Hide PIN-protected files from public listings. */
async function publicOnly(userId: string, rows: any[]) {
  const map = await folderLocks(userId);
  return rows.filter((r) => lockState({ id: r.id, folder_id: r.fid, lock_pin_hash: r.lock_pin_hash }, 'file', map).pins.length === 0)
    .map(({ fid, lock_pin_hash, ...rest }) => rest);
}

async function shareFor(token: string) {
  const s = await one(`select s.*, f.folder_id, f.lock_pin_hash, f.name, f.mime_type, f.category, f.size_bytes, f.width, f.height, f.duration_seconds, f.blob_id, f.thumb_blob_id, f.created_at as file_created_at,
      u.username, u.display_name
      from share_links s join files f on f.id=s.file_id join users u on u.id=s.user_id
      where s.token=$1 and not f.is_deleted`, [token]);
  if (!s || !s.is_active) throw new HttpError(404, 'This link is no longer available', 'link_inactive');
  if (s.expires_at && new Date(s.expires_at) < new Date()) throw new HttpError(410, 'This link has expired', 'link_expired');
  if (await pinProtected(s.user_id, { id: s.file_id, folder_id: s.folder_id, lock_pin_hash: s.lock_pin_hash })) throw new HttpError(404, 'This link is no longer available', 'link_inactive');
  return s;
}

publicRouter.get('/public/share/:token', ah(async (req, res) => {
  const s = await shareFor(tok(req.params.token));
  await query('update share_links set view_count=view_count+1 where id=$1', [s.id]);
  res.json({
    file: { name: s.name, mime_type: s.mime_type, category: s.category, size_bytes: s.size_bytes, width: s.width, height: s.height,
      duration_seconds: s.duration_seconds == null ? null : Number(s.duration_seconds), has_thumb: !!s.thumb_blob_id, created_at: s.file_created_at },
    owner: { username: s.username, display_name: s.display_name },
    allow_download: s.allow_download, expires_at: s.expires_at,
  });
}));

publicRouter.get('/public/share/:token/content', ah(async (req, res) => {
  const s = await shareFor(tok(req.params.token));
  const download = req.query.download === '1';
  if (download && !s.allow_download) throw new HttpError(403, 'Downloading is disabled for this link');
  if (download) await query('update share_links set download_count=download_count+1 where id=$1', [s.id]);
  await sendBlob(req, res, { blobId: s.blob_id, name: s.name, mime: s.mime_type, download, cache: 'private' });
}));

publicRouter.get('/public/share/:token/thumb', ah(async (req, res) => {
  const s = await shareFor(tok(req.params.token));
  if (!s.thumb_blob_id) throw new HttpError(404, 'No thumbnail');
  await sendBlob(req, res, { blobId: s.thumb_blob_id, name: 'thumb.jpg', mime: 'image/jpeg' });
}));

async function publicAlbum(token: string) {
  const a = await one(`select a.*, u.username, u.display_name from albums a join users u on u.id=a.user_id where a.share_token=$1 and a.is_public`, [token]);
  if (!a) throw new HttpError(404, 'Album not found or private');
  return a;
}

publicRouter.get('/public/album/:token', ah(async (req, res) => {
  const a = await publicAlbum(tok(req.params.token));
  const all = await query(`select ${PUBLIC_FILE_COLS.split(', ').map((c) => 'f.' + c).join(', ')}, f.folder_id as fid, f.lock_pin_hash from album_items ai join files f on f.id=ai.file_id
      where ai.album_id=$1 and not f.is_deleted order by ai.position`, [a.id]);
  const files = await publicOnly(a.user_id, all);
  res.json({ album: { title: a.title, description: a.description, created_at: a.created_at, owner: { username: a.username, display_name: a.display_name } }, files: files.map(pub) });
}));

publicRouter.get('/public/album/:token/files/:fileId/:kind', ah(async (req, res) => {
  if (!['content', 'thumb'].includes(String(req.params.kind))) throw new HttpError(404, 'Not found');
  const a = await publicAlbum(tok(req.params.token));
  const fileId = uuidParam(req, 'fileId');
  const f = await one(`select f.* from album_items ai join files f on f.id=ai.file_id where ai.album_id=$1 and f.id=$2 and not f.is_deleted`, [a.id, fileId]);
  if (!f || await pinProtected(f.user_id, f)) throw new HttpError(404, 'File not found');
  if (req.params.kind === 'thumb') {
    if (!f.thumb_blob_id) throw new HttpError(404, 'No thumbnail');
    return sendBlob(req, res, { blobId: f.thumb_blob_id, name: 'thumb.jpg', mime: 'image/jpeg' });
  }
  await sendBlob(req, res, { blobId: f.blob_id, name: f.name, mime: f.mime_type, download: req.query.download === '1' });
}));

publicRouter.get('/public/profile/:username', ah(async (req, res) => {
  const username = String(req.params.username || '').toLowerCase();
  const u = await one('select id, username, display_name, bio, avatar_blob_id, created_at, is_public_profile from users where username=$1', [username]);
  if (!u || !u.is_public_profile) throw new HttpError(404, 'Profile not found or private');
  const all = await query(`select ${PUBLIC_FILE_COLS}, folder_id as fid, lock_pin_hash from files where user_id=$1 and is_public and not is_deleted order by created_at desc limit 500`, [u.id]);
  const files = await publicOnly(u.id, all);
  const albums = await query(`select a.id, a.title, a.description, a.share_token, a.created_at, a.cover_file_id,
      (select count(*) from album_items ai join files f on f.id=ai.file_id where ai.album_id=a.id and not f.is_deleted)::int as count,
      coalesce(a.cover_file_id, (select ai.file_id from album_items ai join files f on f.id=ai.file_id where ai.album_id=a.id and not f.is_deleted and f.thumb_blob_id is not null order by ai.position limit 1)) as cover_id
      from albums a where a.user_id=$1 and a.is_public order by a.created_at desc`, [u.id]);
  res.json({
    profile: { username: u.username, display_name: u.display_name, bio: u.bio, created_at: u.created_at, avatar_url: u.avatar_blob_id ? `/api/public/avatar/${u.id}?v=${String(u.avatar_blob_id).slice(0, 8)}` : null },
    files: files.map(pub), albums,
  });
}));

publicRouter.get('/public/files/:id/:kind', ah(async (req, res) => {
  if (!['content', 'thumb'].includes(String(req.params.kind))) throw new HttpError(404, 'Not found');
  const f = await one(`select f.* from files f join users u on u.id=f.user_id where f.id=$1 and f.is_public and not f.is_deleted`, [uuidParam(req)]);
  if (!f || await pinProtected(f.user_id, f)) throw new HttpError(404, 'File not found');
  if (req.params.kind === 'thumb') {
    if (!f.thumb_blob_id) throw new HttpError(404, 'No thumbnail');
    return sendBlob(req, res, { blobId: f.thumb_blob_id, name: 'thumb.jpg', mime: 'image/jpeg', cache: 'public' });
  }
  await sendBlob(req, res, { blobId: f.blob_id, name: f.name, mime: f.mime_type, download: req.query.download === '1', cache: 'public' });
}));

publicRouter.get('/public/avatar/:userId', ah(async (req, res) => {
  const id = req.params.userId;
  if (!isUuid(id)) throw new HttpError(404, 'Not found');
  const u = await one('select avatar_blob_id from users where id=$1', [id]);
  if (!u?.avatar_blob_id) throw new HttpError(404, 'No avatar');
  await sendBlob(req, res, { blobId: u.avatar_blob_id, name: 'avatar.jpg', mime: 'image/jpeg', cache: 'public' });
}));
