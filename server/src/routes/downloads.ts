import { Router, type Response } from 'express';
import { ah, HttpError, uuidParam, optUuidList, contentDisposition, str } from '../lib/http.js';
import { requireAuth, uid } from '../middleware/auth.js';
import { writeZip, type ZipEntry } from '../lib/zip.js';
import { filesEntries, folderEntries, albumEntries } from '../lib/collect.js';
import { logActivity } from '../lib/activity.js';
import { blockedAmong } from '../lib/locks.js';
import type { Request } from 'express';

/** Drop PIN-protected files whose PIN hasn't been entered (explicitly requested ones → 423). */
async function guard(req: Request, u: string, entries: ZipEntry[], explicit: string[] = []) {
  const blocked = await blockedAmong(req, u, entries.map((e) => e.fileId!).filter(Boolean));
  if (explicit.some((id) => blocked.has(id))) throw new HttpError(423, 'Enter the PIN of the protected items first', 'pin_required');
  return entries.filter((e) => !e.fileId || !blocked.has(e.fileId));
}

export const downloadsRouter = Router();
downloadsRouter.use(requireAuth);

async function streamZip(res: Response, name: string, entries: ZipEntry[]) {
  const ac = new AbortController();
  res.on('close', () => { if (!res.writableFinished) ac.abort(); });
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', contentDisposition(`${name}.zip`));
  res.setHeader('X-Zip-Entries', String(entries.length));
  res.setHeader('Cache-Control', 'no-store');
  try {
    await writeZip(entries, res, { signal: ac.signal });
  } catch (e) {
    if (!res.headersSent) throw e;
    res.destroy();
  }
}

/** Multi-file (and multi-folder) ZIP download, streamed. */
downloadsRouter.post('/downloads/zip', ah(async (req, res) => {
  const u = uid(req);
  const fileIds = optUuidList(req.body?.fileIds, 'fileIds');
  const folderIds = optUuidList(req.body?.folderIds, 'folderIds');
  if (!fileIds.length && !folderIds.length) throw new HttpError(400, 'Nothing selected');
  let entries: ZipEntry[] = fileIds.length ? await filesEntries(u, fileIds) : [];
  for (const id of folderIds) entries.push(...(await folderEntries(u, id)).entries);
  entries = await guard(req, u, entries, fileIds);
  const name = req.body?.name ? str(req.body.name, 'name', { max: 100 }) : `MYSPACE-${new Date().toISOString().slice(0, 10)}`;
  await logActivity(u, 'download_zip', 'file', null, name, { files: entries.length });
  await streamZip(res, name, entries);
}));

downloadsRouter.get('/folders/:id/zip', ah(async (req, res) => {
  const r = await folderEntries(uid(req), uuidParam(req));
  const name = r.name; const entries = await guard(req, uid(req), r.entries);
  await logActivity(uid(req), 'download_folder', 'folder', req.params.id as string, name, { files: entries.length });
  await streamZip(res, name, entries);
}));

downloadsRouter.get('/albums/:id/zip', ah(async (req, res) => {
  const r = await albumEntries(uid(req), uuidParam(req));
  const name = r.name; const entries = await guard(req, uid(req), r.entries);
  await logActivity(uid(req), 'download_album', 'album', req.params.id as string, name, { files: entries.length });
  await streamZip(res, name, entries);
}));
