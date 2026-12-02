import { Router, type Response } from 'express';
import { ah, HttpError, uuidParam, optUuidList, contentDisposition, str } from '../lib/http.js';
import { requireAuth, uid } from '../middleware/auth.js';
import { writeZip, type ZipEntry } from '../lib/zip.js';
import { filesEntries, folderEntries, albumEntries } from '../lib/collect.js';
import { logActivity } from '../lib/activity.js';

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
  const entries: ZipEntry[] = fileIds.length ? await filesEntries(u, fileIds) : [];
  for (const id of folderIds) entries.push(...(await folderEntries(u, id)).entries);
  const name = req.body?.name ? str(req.body.name, 'name', { max: 100 }) : `MYSPACE-${new Date().toISOString().slice(0, 10)}`;
  await logActivity(u, 'download_zip', 'file', null, name, { files: entries.length });
  await streamZip(res, name, entries);
}));

downloadsRouter.get('/folders/:id/zip', ah(async (req, res) => {
  const { name, entries } = await folderEntries(uid(req), uuidParam(req));
  await logActivity(uid(req), 'download_folder', 'folder', req.params.id as string, name, { files: entries.length });
  await streamZip(res, name, entries);
}));

downloadsRouter.get('/albums/:id/zip', ah(async (req, res) => {
  const { name, entries } = await albumEntries(uid(req), uuidParam(req));
  await logActivity(uid(req), 'download_album', 'album', req.params.id as string, name, { files: entries.length });
  await streamZip(res, name, entries);
}));
