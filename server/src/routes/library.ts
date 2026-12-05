import { Router } from 'express';
import { one, query, tx } from '../db/pool.js';
import { ah, HttpError, uuidParam, uuidList, optUuidList, str, cleanName, isUuid } from '../lib/http.js';
import { requireAuth, uid } from '../middleware/auth.js';
import { filesWithTags, presentFile, assertFolder } from '../lib/ingest.js';
import { storage } from '../lib/storage.js';
import { assertQuota, quotaInfo } from '../lib/quota.js';
import { logActivity } from '../lib/activity.js';
import { randomToken } from '../lib/auth.js';
import { folderLocks, grantsOf, lockState, missingPin, presentLock, assertMutable, assertTargetFolderOpen, assertContentAccess, blockedFileIds } from '../lib/locks.js';

/** Add lock info (effective lock through parent folders + whether a PIN still has to be entered) to library rows. */
async function annotateLocks(req: any, u: string, files: any[], folders: any[]) {
  const map = await folderLocks(u);
  const grants = grantsOf(req, u);
  const pinRows = await query<{ id: string; lock_pin_hash: string }>('select id, lock_pin_hash from files where user_id=$1 and lock_pin_hash is not null', [u]);
  const pinOf = new Map(pinRows.map((r) => [r.id, r.lock_pin_hash]));
  const outFiles = files.map((f) => {
    const st = lockState({ ...f, lock_pin_hash: pinOf.get(f.id) ?? null }, 'file', map);
    const miss = missingPin(st, grants);
    return { ...f, locked_effective: st.locked, pin_required: !!miss, pin_target: miss ? { id: miss.id, kind: miss.kind } : null };
  });
  const outFolders = folders.map((f) => presentLock(f, 'folder', map, grants));
  return { files: outFiles, folders: outFolders };
}

export const libraryRouter = Router();
libraryRouter.use(requireAuth);

const stripFolder = (f: any) => { if (!f) return f; const { lock_pin_hash, ...rest } = f; return { ...rest, has_pin: !!lock_pin_hash }; };
const COLOR_RE = /^#[0-9a-f]{6}$/i;
const color = (v: unknown, d: string) => (typeof v === 'string' && COLOR_RE.test(v) ? v : d);

// ---------- bootstrap ----------
libraryRouter.get('/library', ah(async (req, res) => {
  const u = uid(req);
  const [files, folders, tags, albums, playlists, shares, storageInfo] = await Promise.all([
    filesWithTags(u, 'not f.is_deleted', []),
    query('select * from folders where user_id=$1 and not is_deleted order by name', [u]),
    query('select * from tags where user_id=$1 order by name', [u]),
    query(`select a.*, coalesce(array_agg(ai.file_id order by ai.position) filter (where ai.file_id is not null), '{}') as file_ids
           from albums a left join album_items ai on ai.album_id=a.id where a.user_id=$1 group by a.id order by a.created_at desc`, [u]),
    query(`select p.*, coalesce(array_agg(pi.file_id order by pi.position) filter (where pi.file_id is not null), '{}') as file_ids
           from playlists p left join playlist_items pi on pi.playlist_id=p.id where p.user_id=$1 group by p.id order by p.created_at desc`, [u]),
    query('select * from share_links where user_id=$1 order by created_at desc', [u]),
    quotaInfo(u),
  ]);
  const locked = await annotateLocks(req, u, files, folders);
  res.json({ files: locked.files, folders: locked.folders, tags, albums, playlists, shares, storage: storageInfo });
}));

libraryRouter.get('/dashboard', ah(async (req, res) => {
  const u = uid(req);
  const [byCat, totals, recentFiles, recentFolders, favorites, activity, storageInfo, extra] = await Promise.all([
    query(`select category, count(*)::int as count, coalesce(sum(size_bytes),0)::bigint as bytes from files where user_id=$1 and not is_deleted group by category`, [u]),
    one(`select count(*) filter (where not is_deleted)::int as files, count(*) filter (where is_deleted)::int as trashed,
           count(*) filter (where is_favorite and not is_deleted)::int as favorites, count(*) filter (where is_public and not is_deleted)::int as public
         from files where user_id=$1`, [u]),
    filesWithTags(u, 'not f.is_deleted', []).then((r) => r.slice(0, 8)),
    query('select * from folders where user_id=$1 and not is_deleted order by updated_at desc limit 6', [u]),
    filesWithTags(u, 'not f.is_deleted and f.is_favorite', []).then((r) => r.slice(0, 8)),
    query('select * from activity_logs where user_id=$1 order by created_at desc limit 12', [u]),
    quotaInfo(u),
    one(`select (select count(*) from folders where user_id=$1 and not is_deleted)::int as folders,
                (select coalesce(sum(size_bytes),0) from blobs where owner_id=$1 and kind in ('rendition','export'))::bigint as derived_bytes,
                (select coalesce(sum(size_bytes),0) from blobs where owner_id=$1 and kind in ('thumb','avatar'))::bigint as preview_bytes,
                (select coalesce(sum(size_bytes),0) from files where user_id=$1 and is_deleted)::bigint as trash_bytes`, [u]),
  ]);
  res.json({ byCategory: byCat, totals: { ...totals, folders: extra.folders }, storage: { ...storageInfo, derived: extra.derived_bytes, previews: extra.preview_bytes, trash: extra.trash_bytes }, recentFiles, recentFolders, favorites, activity });
}));

libraryRouter.get('/activity', ah(async (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  res.json({ activity: await query('select * from activity_logs where user_id=$1 order by created_at desc limit $2', [uid(req), limit]) });
}));

libraryRouter.get('/duplicates', ah(async (req, res) => {
  const files = await filesWithTags(uid(req), `not f.is_deleted and f.sha256_hash in (
      select sha256_hash from files where user_id=$1 and not is_deleted and sha256_hash is not null group by sha256_hash having count(*) > 1)`, []);
  const groups = new Map<string, any[]>();
  for (const f of files) { const g = groups.get(f.sha256_hash) ?? []; g.push(f); groups.set(f.sha256_hash, g); }
  const out = [...groups.entries()].map(([hash, items]) => ({
    hash, size: items[0].size_bytes, files: items.sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at)),
    wasted: items[0].size_bytes * (items.length - 1),
  })).sort((a, b) => b.wasted - a.wasted);
  res.json({ groups: out });
}));

// ---------- folders ----------
async function wouldCycle(userId: string, folderId: string, newParent: string | null) {
  if (!newParent) return false;
  if (newParent === folderId) return true;
  const r = await one(`with recursive t as (select id from folders where id=$1 and user_id=$3
     union all select f.id from folders f join t on f.parent_id=t.id where f.user_id=$3) select 1 from t where id=$2`, [folderId, newParent, userId]);
  return !!r;
}

libraryRouter.post('/folders', ah(async (req, res) => {
  const name = cleanName(req.body?.name);
  const parentId = req.body?.parentId ? (isUuid(req.body.parentId) ? req.body.parentId : null) : null;
  if (req.body?.parentId && !parentId) throw new HttpError(400, 'Invalid parentId');
  await assertFolder(uid(req), parentId);
  const f = await one('insert into folders (user_id, parent_id, name, color) values ($1,$2,$3,$4) returning *', [uid(req), parentId, name, color(req.body?.color, '#3b82f6')]);
  await logActivity(uid(req), 'folder_create', 'folder', f.id, name);
  res.status(201).json({ folder: stripFolder(f) });
}));

libraryRouter.patch('/folders/:id', ah(async (req, res) => {
  const id = uuidParam(req);
  const cur = await one('select * from folders where id=$1 and user_id=$2 and not is_deleted', [id, uid(req)]);
  if (!cur) throw new HttpError(404, 'Folder not found');
  const b = req.body ?? {};
  let name = cur.name, parent = cur.parent_id, col = cur.color;
  if (b.name !== undefined) name = cleanName(b.name);
  if (b.color !== undefined) col = color(b.color, cur.color);
  if ((b.name !== undefined && name !== cur.name) || b.parentId !== undefined) await assertMutable(uid(req), [], [cur]);
  if (b.parentId !== undefined) {
    parent = b.parentId === null || b.parentId === '' ? null : b.parentId;
    if (parent && !isUuid(parent)) throw new HttpError(400, 'Invalid parentId');
    await assertFolder(uid(req), parent);
    await assertTargetFolderOpen(uid(req), parent);
    if (await wouldCycle(uid(req), id, parent)) throw new HttpError(400, 'A folder cannot be moved into itself', 'cycle');
  }
  const f = await one('update folders set name=$3, parent_id=$4, color=$5, updated_at=now() where id=$1 and user_id=$2 returning *', [id, uid(req), name, parent, col]);
  await logActivity(uid(req), b.parentId !== undefined ? 'folder_move' : 'folder_rename', 'folder', id, name);
  res.json({ folder: stripFolder(f) });
}));

libraryRouter.post('/folders/:id/copy', ah(async (req, res) => {
  const id = uuidParam(req);
  const u = uid(req);
  const target = req.body?.parentId ? String(req.body.parentId) : null;
  if (target && !isUuid(target)) throw new HttpError(400, 'Invalid parentId');
  await assertFolder(u, target);
  if (await wouldCycle(u, id, target)) throw new HttpError(400, 'A folder cannot be copied into itself', 'cycle');
  await assertTargetFolderOpen(u, target);
  const tree = await query(`with recursive t as (select * from folders where id=$1 and user_id=$2 and not is_deleted
      union all select f.* from folders f join t on f.parent_id=t.id where f.user_id=$2 and not f.is_deleted) select * from t`, [id, u]);
  if (!tree.length) throw new HttpError(404, 'Folder not found');
  const files = await query('select * from files where user_id=$1 and folder_id = any($2::uuid[]) and not is_deleted', [u, tree.map((t) => t.id)]);
  if ((await blockedFileIds(req, u, files)).size) throw new HttpError(423, 'Enter the PIN of the protected items first', 'pin_required');
  await assertQuota(u, files.reduce((s, f) => s + Number(f.size_bytes), 0));
  const map = new Map<string, string>();
  for (const f of tree) { // tree is ordered parents-first by the recursive CTE
    const parent = f.id === id ? target : map.get(f.parent_id)!;
    const name = f.id === id ? `${f.name} (copy)` : f.name;
    const n = await one('insert into folders (user_id, parent_id, name, color) values ($1,$2,$3,$4) returning id', [u, parent, name, f.color]);
    map.set(f.id, n.id);
  }
  for (const f of files) await copyFileRow(u, f, map.get(f.folder_id)!, f.name);
  await logActivity(u, 'folder_copy', 'folder', map.get(id)!, tree[0].name, { files: files.length });
  res.status(201).json({ folderId: map.get(id), files: files.length });
}));

// ---------- files ----------
async function copyFileRow(u: string, f: any, folderId: string | null, name: string) {
  const blob = await storage.copy(f.blob_id, u, 'file');
  const thumb = f.thumb_blob_id ? await storage.copy(f.thumb_blob_id, u, 'thumb').catch(() => null) : null;
  return one(`insert into files (user_id, folder_id, name, original_name, mime_type, category, size_bytes, blob_id, thumb_blob_id, sha256_hash,
      width, height, duration_seconds, bitrate, fps, notes) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning *`,
    [u, folderId, name, f.original_name, f.mime_type, f.category, f.size_bytes, blob.id, thumb?.id ?? null, f.sha256_hash, f.width, f.height, f.duration_seconds, f.bitrate, f.fps, f.notes]);
}

libraryRouter.patch('/files/:id', ah(async (req, res) => {
  const id = uuidParam(req);
  const u = uid(req);
  const cur = await one('select * from files where id=$1 and user_id=$2 and not is_deleted', [id, u]);
  if (!cur) throw new HttpError(404, 'File not found');
  const b = req.body ?? {};
  if ((b.name !== undefined && b.name !== cur.name) || (b.folderId !== undefined && (b.folderId || null) !== cur.folder_id) || (b.isPublic === true && !cur.is_public)) await assertMutable(u, [cur]);
  if (b.folderId) await assertTargetFolderOpen(u, String(b.folderId));
  const sets: string[] = []; const vals: unknown[] = [id, u];
  const add = (c: string, v: unknown) => { vals.push(v); sets.push(`${c}=$${vals.length}`); };
  if (b.name !== undefined) add('name', cleanName(b.name));
  if (b.notes !== undefined) add('notes', str(b.notes, 'notes', { min: 0, max: 5000, optional: true }));
  if (b.isFavorite !== undefined) add('is_favorite', !!b.isFavorite);
  if (b.isPublic !== undefined) add('is_public', !!b.isPublic);
  if (b.folderId !== undefined) {
    const fid = b.folderId === null || b.folderId === '' ? null : b.folderId;
    if (fid && !isUuid(fid)) throw new HttpError(400, 'Invalid folderId');
    await assertFolder(u, fid);
    add('folder_id', fid);
  }
  if (!sets.length) throw new HttpError(400, 'Nothing to update');
  const f = await one(`update files set ${sets.join(', ')}, updated_at=now() where id=$1 and user_id=$2 returning *`, vals);
  const action = b.name !== undefined ? 'rename' : b.folderId !== undefined ? 'move' : b.isPublic !== undefined ? (b.isPublic ? 'make_public' : 'make_private') : b.isFavorite !== undefined ? (b.isFavorite ? 'favorite' : 'unfavorite') : 'note';
  await logActivity(u, action, 'file', id, f.name);
  res.json({ file: presentFile(f) });
}));

libraryRouter.post('/files/bulk', ah(async (req, res) => {
  const ids = uuidList(req.body?.fileIds, 'fileIds');
  const u = uid(req);
  const action = String(req.body?.action || '');
  let sql: string; const params: unknown[] = [u, ids];
  switch (action) {
    case 'favorite': sql = 'is_favorite=true'; break;
    case 'unfavorite': sql = 'is_favorite=false'; break;
    case 'public': sql = 'is_public=true'; await assertMutable(u, await query('select id, folder_id, is_locked from files where user_id=$1 and id = any($2::uuid[])', [u, ids])); break;
    case 'private': sql = 'is_public=false'; break;
    case 'move': {
      const fid = req.body?.folderId ? String(req.body.folderId) : null;
      if (fid && !isUuid(fid)) throw new HttpError(400, 'Invalid folderId');
      await assertFolder(u, fid);
      await assertTargetFolderOpen(u, fid);
      await assertMutable(u, await query('select id, folder_id, is_locked from files where user_id=$1 and id = any($2::uuid[])', [u, ids]));
      params.push(fid); sql = 'folder_id=$3'; break;
    }
    default: throw new HttpError(400, 'Unknown action');
  }
  const r = await query(`update files set ${sql}, updated_at=now() where user_id=$1 and id = any($2::uuid[]) and not is_deleted returning id`, params);
  await logActivity(u, `bulk_${action}`, 'file', null, null, { count: r.length });
  res.json({ updated: r.length });
}));

libraryRouter.post('/files/:id/copy', ah(async (req, res) => {
  const id = uuidParam(req);
  const u = uid(req);
  const f = await one('select * from files where id=$1 and user_id=$2 and not is_deleted', [id, u]);
  if (!f) throw new HttpError(404, 'File not found');
  const target = req.body?.folderId === undefined ? f.folder_id : (req.body.folderId || null);
  if (target && !isUuid(target)) throw new HttpError(400, 'Invalid folderId');
  await assertFolder(u, target);
  await assertTargetFolderOpen(u, target);
  await assertContentAccess(req, u, f);
  await assertQuota(u, Number(f.size_bytes));
  const dot = f.name.lastIndexOf('.');
  const name = target === f.folder_id ? (dot > 0 ? `${f.name.slice(0, dot)} (copy)${f.name.slice(dot)}` : `${f.name} (copy)`) : f.name;
  const n = await copyFileRow(u, f, target, name);
  await logActivity(u, 'copy', 'file', n.id, name);
  res.status(201).json({ file: presentFile(n) });
}));

// ---------- trash ----------
async function descendantFolders(u: string, ids: string[], includeDeleted = true) {
  if (!ids.length) return [] as string[];
  const rows = await query<{ id: string }>(`with recursive t as (select id from folders where id = any($1::uuid[]) and user_id=$2
      union all select f.id from folders f join t on f.parent_id=t.id where f.user_id=$2 ${includeDeleted ? '' : 'and not f.is_deleted'}) select distinct id from t`, [ids, u]);
  return rows.map((r) => r.id);
}

libraryRouter.post('/items/trash', ah(async (req, res) => {
  const u = uid(req);
  const fileIds = optUuidList(req.body?.fileIds, 'fileIds');
  const folderIds = optUuidList(req.body?.folderIds, 'folderIds');
  if (!fileIds.length && !folderIds.length) throw new HttpError(400, 'Nothing selected');
  const all = await descendantFolders(u, folderIds, false);
  const targetFiles = await query('select id, folder_id, is_locked from files where user_id=$1 and not is_deleted and (id = any($2::uuid[]) or folder_id = any($3::uuid[]))', [u, fileIds, all]);
  const targetFolders = await query('select id, parent_id, is_locked from folders where user_id=$1 and id = any($2::uuid[])', [u, all]);
  await assertMutable(u, targetFiles, targetFolders);
  await tx(async (c) => {
    if (fileIds.length) await c.query('update files set is_deleted=true, deleted_at=now() where user_id=$1 and id = any($2::uuid[]) and not is_deleted', [u, fileIds]);
    if (all.length) {
      await c.query('update folders set is_deleted=true, deleted_at=now() where user_id=$1 and id = any($2::uuid[]) and not is_deleted', [u, all]);
      await c.query('update files set is_deleted=true, deleted_at=now() where user_id=$1 and folder_id = any($2::uuid[]) and not is_deleted', [u, all]);
    }
  });
  await logActivity(u, 'trash', 'items', null, null, { files: fileIds.length, folders: folderIds.length });
  res.json({ ok: true });
}));

libraryRouter.get('/trash', ah(async (req, res) => {
  const u = uid(req);
  const files = await filesWithTags(u, `f.is_deleted and (f.folder_id is null or f.folder_id not in (select id from folders where user_id=$1 and is_deleted))`, []);
  const folders = await query(`select fo.*, (select count(*) from files where folder_id=fo.id)::int as file_count from folders fo where fo.user_id=$1 and fo.is_deleted
      and (fo.parent_id is null or fo.parent_id not in (select id from folders where user_id=$1 and is_deleted)) order by fo.deleted_at desc`, [u]);
  res.json({ files, folders: folders.map(stripFolder) });
}));

libraryRouter.post('/items/restore', ah(async (req, res) => {
  const u = uid(req);
  const fileIds = optUuidList(req.body?.fileIds, 'fileIds');
  const folderIds = optUuidList(req.body?.folderIds, 'folderIds');
  const all = await descendantFolders(u, folderIds);
  await tx(async (c) => {
    if (all.length) {
      await c.query('update folders set is_deleted=false, deleted_at=null where user_id=$1 and id = any($2::uuid[])', [u, all]);
      await c.query('update files set is_deleted=false, deleted_at=null where user_id=$1 and folder_id = any($2::uuid[])', [u, all]);
      // a restored top folder whose parent is still in the trash goes back to the root
      await c.query(`update folders set parent_id=null where user_id=$1 and id = any($2::uuid[]) and parent_id in (select id from folders where user_id=$1 and is_deleted)`, [u, folderIds]);
    }
    if (fileIds.length) {
      await c.query('update files set is_deleted=false, deleted_at=null where user_id=$1 and id = any($2::uuid[])', [u, fileIds]);
      await c.query(`update files set folder_id=null where user_id=$1 and id = any($2::uuid[]) and folder_id in (select id from folders where user_id=$1 and is_deleted)`, [u, fileIds]);
    }
  });
  await logActivity(u, 'restore', 'items', null, null, { files: fileIds.length, folders: folderIds.length });
  res.json({ ok: true });
}));

async function purge(u: string, fileIds: string[], folderIds: string[]) {
  const allFolders = await descendantFolders(u, folderIds);
  const files = await query<{ id: string; blob_id: string; thumb_blob_id: string }>(
    `select id, blob_id, thumb_blob_id from files where user_id=$1 and (id = any($2::uuid[]) or folder_id = any($3::uuid[]))`, [u, fileIds, allFolders]);
  const ids = files.map((f) => f.id);
  const rend = ids.length ? await query<{ blob_id: string }>('select blob_id from media_renditions where user_id=$1 and file_id = any($2::uuid[])', [u, ids]) : [];
  await tx(async (c) => {
    if (ids.length) await c.query('delete from files where user_id=$1 and id = any($2::uuid[])', [u, ids]);
    if (allFolders.length) await c.query('delete from folders where user_id=$1 and id = any($2::uuid[])', [u, allFolders]);
  });
  await storage.remove([...files.flatMap((f) => [f.blob_id, f.thumb_blob_id]), ...rend.map((r) => r.blob_id)]);
  return ids.length;
}

libraryRouter.post('/items/purge', ah(async (req, res) => {
  const u = uid(req);
  const fileIds = optUuidList(req.body?.fileIds, 'fileIds');
  const folderIds = optUuidList(req.body?.folderIds, 'folderIds');
  if (!fileIds.length && !folderIds.length) throw new HttpError(400, 'Nothing selected');
  // only items already in the trash can be permanently deleted
  const okFiles = fileIds.length ? (await query('select id from files where user_id=$1 and id = any($2::uuid[]) and is_deleted', [u, fileIds])).map((r) => r.id) : [];
  const okFolders = folderIds.length ? (await query('select id from folders where user_id=$1 and id = any($2::uuid[]) and is_deleted', [u, folderIds])).map((r) => r.id) : [];
  const n = await purge(u, okFiles, okFolders);
  await logActivity(u, 'purge', 'items', null, null, { files: n });
  res.json({ deleted: n });
}));

libraryRouter.post('/trash/empty', ah(async (req, res) => {
  const u = uid(req);
  const files = (await query('select id from files where user_id=$1 and is_deleted', [u])).map((r) => r.id);
  const folders = (await query('select id from folders where user_id=$1 and is_deleted', [u])).map((r) => r.id);
  const n = await purge(u, files, folders);
  await logActivity(u, 'empty_trash', 'items', null, null, { files: n });
  res.json({ deleted: n });
}));

// ---------- tags ----------
libraryRouter.post('/tags', ah(async (req, res) => {
  const name = str(req.body?.name, 'name', { max: 40 });
  const ex = await one('select * from tags where user_id=$1 and lower(name)=lower($2)', [uid(req), name]);
  if (ex) return res.json({ tag: ex });
  const t = await one('insert into tags (user_id, name, color) values ($1,$2,$3) returning *', [uid(req), name, color(req.body?.color, '#8b5cf6')]);
  res.status(201).json({ tag: t });
}));
libraryRouter.patch('/tags/:id', ah(async (req, res) => {
  const id = uuidParam(req);
  const cur = await one('select * from tags where id=$1 and user_id=$2', [id, uid(req)]);
  if (!cur) throw new HttpError(404, 'Tag not found');
  const t = await one('update tags set name=$3, color=$4 where id=$1 and user_id=$2 returning *',
    [id, uid(req), req.body?.name !== undefined ? str(req.body.name, 'name', { max: 40 }) : cur.name, color(req.body?.color, cur.color)]);
  res.json({ tag: t });
}));
libraryRouter.delete('/tags/:id', ah(async (req, res) => {
  const r = await query('delete from tags where id=$1 and user_id=$2 returning id', [uuidParam(req), uid(req)]);
  if (!r.length) throw new HttpError(404, 'Tag not found');
  res.json({ ok: true });
}));
libraryRouter.post('/tags/:id/assign', ah(async (req, res) => {
  const id = uuidParam(req); const u = uid(req);
  const ids = uuidList(req.body?.fileIds, 'fileIds');
  if (!(await one('select 1 from tags where id=$1 and user_id=$2', [id, u]))) throw new HttpError(404, 'Tag not found');
  const r = await query(`insert into file_tags (file_id, tag_id, user_id) select id, $2, $1 from files where user_id=$1 and id = any($3::uuid[]) on conflict do nothing returning file_id`, [u, id, ids]);
  res.json({ assigned: r.length });
}));
libraryRouter.post('/tags/:id/unassign', ah(async (req, res) => {
  const id = uuidParam(req); const u = uid(req);
  const ids = uuidList(req.body?.fileIds, 'fileIds');
  const r = await query('delete from file_tags where user_id=$1 and tag_id=$2 and file_id = any($3::uuid[]) returning file_id', [u, id, ids]);
  res.json({ removed: r.length });
}));

// ---------- albums & playlists ----------
function collection(kind: 'albums' | 'playlists') {
  const itemTable = kind === 'albums' ? 'album_items' : 'playlist_items';
  const fk = kind === 'albums' ? 'album_id' : 'playlist_id';
  const titleCol = 'title';
  const allowedCat = kind === 'albums' ? `('image','gif','video')` : `('audio','video')`;

  libraryRouter.post(`/${kind}`, ah(async (req, res) => {
    const title = str(req.body?.title, 'title', { max: 120 });
    const description = str(req.body?.description, 'description', { min: 0, max: 1000, optional: true });
    const row = kind === 'albums'
      ? await one('insert into albums (user_id, title, description, is_public, share_token) values ($1,$2,$3,$4,$5) returning *', [uid(req), title, description, !!req.body?.isPublic, randomToken(12)])
      : await one('insert into playlists (user_id, title, description, is_public) values ($1,$2,$3,$4) returning *', [uid(req), title, description, !!req.body?.isPublic]);
    if (req.body?.fileIds) await addItems(uid(req), row.id, optUuidList(req.body.fileIds, 'fileIds'));
    await logActivity(uid(req), `${kind.slice(0, -1)}_create`, kind.slice(0, -1), row.id, title);
    res.status(201).json({ item: row });
  }));

  libraryRouter.patch(`/${kind}/:id`, ah(async (req, res) => {
    const id = uuidParam(req);
    const cur = await one(`select * from ${kind} where id=$1 and user_id=$2`, [id, uid(req)]);
    if (!cur) throw new HttpError(404, 'Not found');
    const b = req.body ?? {};
    const title = b.title !== undefined ? str(b.title, 'title', { max: 120 }) : cur[titleCol];
    const description = b.description !== undefined ? str(b.description, 'description', { min: 0, max: 1000, optional: true }) : cur.description;
    const isPublic = b.isPublic !== undefined ? !!b.isPublic : cur.is_public;
    let row;
    if (kind === 'albums') {
      let cover = cur.cover_file_id;
      if (b.coverFileId !== undefined) {
        cover = b.coverFileId || null;
        if (cover && !(await one('select 1 from files where id=$1 and user_id=$2', [cover, uid(req)]))) throw new HttpError(404, 'File not found');
      }
      row = await one('update albums set title=$3, description=$4, is_public=$5, cover_file_id=$6, updated_at=now() where id=$1 and user_id=$2 returning *', [id, uid(req), title, description, isPublic, cover]);
    } else {
      row = await one('update playlists set title=$3, description=$4, is_public=$5, updated_at=now() where id=$1 and user_id=$2 returning *', [id, uid(req), title, description, isPublic]);
    }
    res.json({ item: row });
  }));

  libraryRouter.delete(`/${kind}/:id`, ah(async (req, res) => {
    const r = await query(`delete from ${kind} where id=$1 and user_id=$2 returning id, title`, [uuidParam(req), uid(req)]);
    if (!r.length) throw new HttpError(404, 'Not found');
    await logActivity(uid(req), `${kind.slice(0, -1)}_delete`, kind.slice(0, -1), r[0].id, r[0].title);
    res.json({ ok: true });
  }));

  async function addItems(u: string, id: string, fileIds: string[]) {
    if (!fileIds.length) return 0;
    const max = await one(`select coalesce(max(position), -1)::int as m from ${itemTable} where ${fk}=$1`, [id]);
    const r = await query(`insert into ${itemTable} (${fk}, file_id, user_id, position)
        select $2, f.id, $1, $4 + row_number() over (order by f.created_at) from files f where f.user_id=$1 and f.id = any($3::uuid[]) and f.category in ${allowedCat}
        on conflict do nothing returning file_id`, [u, id, fileIds, max.m]);
    return r.length;
  }

  libraryRouter.post(`/${kind}/:id/items`, ah(async (req, res) => {
    const id = uuidParam(req);
    if (!(await one(`select 1 from ${kind} where id=$1 and user_id=$2`, [id, uid(req)]))) throw new HttpError(404, 'Not found');
    res.json({ added: await addItems(uid(req), id, uuidList(req.body?.fileIds, 'fileIds')) });
  }));

  libraryRouter.post(`/${kind}/:id/items/remove`, ah(async (req, res) => {
    const id = uuidParam(req);
    const r = await query(`delete from ${itemTable} where ${fk}=$1 and user_id=$2 and file_id = any($3::uuid[]) returning file_id`, [id, uid(req), uuidList(req.body?.fileIds, 'fileIds')]);
    res.json({ removed: r.length });
  }));

  libraryRouter.put(`/${kind}/:id/order`, ah(async (req, res) => {
    const id = uuidParam(req);
    const ids = uuidList(req.body?.fileIds, 'fileIds');
    if (!(await one(`select 1 from ${kind} where id=$1 and user_id=$2`, [id, uid(req)]))) throw new HttpError(404, 'Not found');
    await tx(async (c) => {
      for (let i = 0; i < ids.length; i++) await c.query(`update ${itemTable} set position=$4 where ${fk}=$1 and user_id=$2 and file_id=$3`, [id, uid(req), ids[i], i]);
    });
    res.json({ ok: true });
  }));
}
collection('albums');
collection('playlists');

// ---------- share links ----------
libraryRouter.post('/shares', ah(async (req, res) => {
  const u = uid(req);
  const fileId = req.body?.fileId;
  if (!isUuid(fileId)) throw new HttpError(400, 'Invalid fileId');
  const f = await one('select id, name from files where id=$1 and user_id=$2 and not is_deleted', [fileId, u]);
  if (!f) throw new HttpError(404, 'File not found');
  const days = Number(req.body?.expiresInDays);
  const expires = Number.isFinite(days) && days > 0 ? new Date(Date.now() + Math.min(days, 3650) * 86400000) : null;
  const s = await one('insert into share_links (user_id, file_id, token, allow_download, expires_at) values ($1,$2,$3,$4,$5) returning *',
    [u, fileId, randomToken(18), req.body?.allowDownload !== false, expires]);
  await logActivity(u, 'share_create', 'file', fileId, f.name);
  res.status(201).json({ share: s });
}));
libraryRouter.patch('/shares/:id', ah(async (req, res) => {
  const id = uuidParam(req);
  const cur = await one('select * from share_links where id=$1 and user_id=$2', [id, uid(req)]);
  if (!cur) throw new HttpError(404, 'Share link not found');
  const s = await one('update share_links set is_active=$3, allow_download=$4 where id=$1 and user_id=$2 returning *',
    [id, uid(req), req.body?.isActive !== undefined ? !!req.body.isActive : cur.is_active, req.body?.allowDownload !== undefined ? !!req.body.allowDownload : cur.allow_download]);
  if (req.body?.isActive === false) await logActivity(uid(req), 'share_revoke', 'file', cur.file_id, null);
  res.json({ share: s });
}));
libraryRouter.delete('/shares/:id', ah(async (req, res) => {
  const r = await query('delete from share_links where id=$1 and user_id=$2 returning file_id', [uuidParam(req), uid(req)]);
  if (!r.length) throw new HttpError(404, 'Share link not found');
  await logActivity(uid(req), 'share_delete', 'file', r[0].file_id, null);
  res.json({ ok: true });
}));
