import { Router } from 'express';
import { one, query } from '../db/pool.js';
import { ah, HttpError, uuidParam } from '../lib/http.js';
import { requireAuth, uid } from '../middleware/auth.js';
import { validatePin, hashPin, checkPin, issueGrant, clearGrants, guardAttempt } from '../lib/locks.js';
import { logActivity } from '../lib/activity.js';

export const locksRouter = Router();
locksRouter.use(requireAuth);

const TABLE = { files: 'files', folders: 'folders' } as const;

for (const kind of ['files', 'folders'] as const) {
  const table = TABLE[kind];
  const entity = kind === 'files' ? 'file' : 'folder';
  const load = async (id: string, u: string) => {
    const row = await one(`select id, name, is_locked, lock_pin_hash from ${table} where id=$1 and user_id=$2 and not is_deleted`, [id, u]);
    if (!row) throw new HttpError(404, `${entity === 'file' ? 'File' : 'Folder'} not found`);
    return row;
  };

  /** Lock an item, optionally with a 4–8 digit PIN. */
  locksRouter.post(`/${kind}/:id/lock`, ah(async (req, res) => {
    const u = uid(req); const id = uuidParam(req);
    const row = await load(id, u);
    if (row.is_locked) throw new HttpError(409, 'Already locked', 'already_locked');
    const pin = req.body?.pin ? validatePin(String(req.body.pin)) : null;
    const hash = pin ? hashPin(pin) : null;
    await query(`update ${table} set is_locked=true, lock_pin_hash=$3, updated_at=now() where id=$1 and user_id=$2`, [id, u, hash]);
    await logActivity(u, 'lock', entity, id, row.name, { pin: !!pin });
    res.json({ ok: true, is_locked: true, has_pin: !!pin });
  }));

  /** Remove the lock (needs the PIN when one was set). */
  locksRouter.post(`/${kind}/:id/unlock`, ah(async (req, res) => {
    const u = uid(req); const id = uuidParam(req);
    const row = await load(id, u);
    if (!row.is_locked) return res.json({ ok: true, is_locked: false, has_pin: false });
    if (row.lock_pin_hash) {
      const g = guardAttempt(u, id);
      const pin = typeof req.body?.pin === 'string' ? req.body.pin : '';
      if (!pin || !checkPin(pin, row.lock_pin_hash)) { g.fail(); throw new HttpError(403, 'Wrong PIN', 'wrong_pin'); }
      g.ok();
    }
    await query(`update ${table} set is_locked=false, lock_pin_hash=null, updated_at=now() where id=$1 and user_id=$2`, [id, u]);
    await logActivity(u, 'unlock', entity, id, row.name);
    res.json({ ok: true, is_locked: false, has_pin: false });
  }));

  /** Check the PIN and open the item for this session (30 minutes) without removing the lock. */
  locksRouter.post(`/${kind}/:id/verify-pin`, ah(async (req, res) => {
    const u = uid(req); const id = uuidParam(req);
    const row = await load(id, u);
    if (!row.lock_pin_hash) throw new HttpError(400, 'This item has no PIN', 'no_pin');
    const g = guardAttempt(u, id);
    const pin = typeof req.body?.pin === 'string' ? req.body.pin : '';
    if (!pin || !checkPin(pin, row.lock_pin_hash)) { g.fail(); throw new HttpError(403, 'Wrong PIN', 'wrong_pin'); }
    g.ok();
    const grant = issueGrant(req, res, u, id, row.lock_pin_hash);
    res.json({ ok: true, ...grant });
  }));
}

/** Re-lock everything opened with a PIN in this session. */
locksRouter.post('/locks/forget', (_req, res) => { clearGrants(res); res.json({ ok: true }); });
