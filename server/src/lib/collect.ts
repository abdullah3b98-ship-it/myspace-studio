import { one, query } from '../db/pool.js';
import { storage } from './storage.js';
import type { ZipEntry } from './zip.js';
import { HttpError } from './http.js';

interface Row { id: string; name: string; blob_id: string; created_at: Date; folder_id: string | null }

const toEntry = (prefix: string) => (r: Row): ZipEntry => ({
  name: prefix ? `${prefix}/${r.name}` : r.name,
  source: () => storage.localPath(r.blob_id),
  date: new Date(r.created_at),
  fileId: r.id,
});

export async function filesEntries(userId: string, fileIds: string[]): Promise<ZipEntry[]> {
  const rows = await query<Row>(
    `select id, name, blob_id, created_at, folder_id from files where user_id=$1 and id = any($2::uuid[]) and blob_id is not null and not is_deleted order by name`,
    [userId, fileIds]);
  if (rows.length === 0) throw new HttpError(404, 'No files found');
  return rows.map(toEntry(''));
}

/** All files under a folder (recursively), with their relative paths. */
export async function folderEntries(userId: string, folderId: string): Promise<{ name: string; entries: ZipEntry[] }> {
  const root = await one<{ id: string; name: string }>('select id, name from folders where id=$1 and user_id=$2 and not is_deleted', [folderId, userId]);
  if (!root) throw new HttpError(404, 'Folder not found');
  const folders = await query<{ id: string; path: string }>(
    `with recursive t as (
       select id, name::text as path from folders where id=$1 and user_id=$2
       union all
       select f.id, t.path || '/' || f.name from folders f join t on f.parent_id=t.id where f.user_id=$2 and not f.is_deleted
     ) select id, path from t`, [folderId, userId]);
  const pathOf = new Map(folders.map((f) => [f.id, f.path]));
  const rows = await query<Row>(
    `select id, name, blob_id, created_at, folder_id from files where user_id=$1 and folder_id = any($2::uuid[]) and blob_id is not null and not is_deleted order by name`,
    [userId, folders.map((f) => f.id)]);
  return { name: root.name, entries: rows.map((r) => toEntry(pathOf.get(r.folder_id!) ?? root.name)(r)) };
}

export async function albumEntries(userId: string, albumId: string): Promise<{ name: string; entries: ZipEntry[] }> {
  const a = await one<{ title: string }>('select title from albums where id=$1 and user_id=$2', [albumId, userId]);
  if (!a) throw new HttpError(404, 'Album not found');
  const rows = await query<Row>(
    `select f.id, f.name, f.blob_id, f.created_at, f.folder_id from album_items ai join files f on f.id=ai.file_id
     where ai.album_id=$1 and f.user_id=$2 and not f.is_deleted and f.blob_id is not null order by ai.position, f.name`, [albumId, userId]);
  return { name: a.title, entries: rows.map(toEntry(a.title.replace(/[\\/]/g, '_'))) };
}
