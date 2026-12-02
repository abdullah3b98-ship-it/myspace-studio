import type { Request, Response, NextFunction } from 'express';
import { verifyJwt } from '../lib/auth.js';
import { one } from '../db/pool.js';

export const COOKIE = 'ms_token';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { user?: { id: string } }
  }
}

export function tokenFrom(req: Request): string | null {
  const h = req.headers.authorization;
  if (h && /^Bearer\s+/i.test(h)) return h.replace(/^Bearer\s+/i, '').trim();
  const c = (req as any).cookies?.[COOKIE];
  return typeof c === 'string' && c ? c : null;
}

export async function resolveUser(req: Request): Promise<{ id: string } | null> {
  const token = tokenFrom(req);
  if (!token) return null;
  const payload = verifyJwt(token);
  if (!payload) return null;
  const u = await one<{ id: string; token_version: number }>('select id, token_version from users where id=$1', [payload.sub]);
  if (!u || u.token_version !== payload.tv) return null;
  return { id: u.id };
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const token = tokenFrom(req);
    if (!token) return res.status(401).json({ error: 'Authentication required', code: 'unauthorized' });
    if (!verifyJwt(token)) return res.status(401).json({ error: 'Invalid or expired session', code: 'unauthorized' });
    const user = await resolveUser(req);
    if (!user) return res.status(401).json({ error: 'Invalid or expired session', code: 'unauthorized' });
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

export const uid = (req: Request) => req.user!.id;
