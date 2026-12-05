import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { hashPassword, verifyPassword } from './auth.js';
import { HttpError } from './http.js';

/**
 * File & folder locking.
 *  - `is_locked`      → the item can't be renamed, moved, trashed or overwritten (a folder lock protects everything inside).
 *  - `lock_pin_hash`  → additionally, opening/downloading the content needs the PIN. A successful PIN check issues a
 *                       short-lived signed "unlock" grant (HttpOnly cookie, also returned as a token for API clients).
 */

export const UNLOCK_COOKIE = 'ms_unlock';
const UNLOCK_TTL_SEC = 30 * 60;
const PIN_RE = /^\d{4,8}$/;

export function validatePin(v: unknown): string {
  if (typeof v !== 'string' || !PIN_RE.test(v)) throw new HttpError(400, 'PIN must be 4–8 digits', 'bad_pin');
  return v;
}
export const hashPin = (pin: string) => hashPassword(pin);
export const checkPin = (pin: string, hash: string) => verifyPassword(pin, hash);
/** Fingerprint of a PIN hash: grants die automatically when the PIN changes or the item is unlocked. */
export const pinFp = (hash: string) => crypto.createHash('sha256').update(hash).digest('base64url').slice(0, 16);

interface Grant { i: string; f: string; e: number }

const sign = (body: string) => crypto.createHmac('sha256', `${config.jwtSecret}:unlock`).update(body).digest('base64url');

function encodeGrants(userId: string, grants: Grant[]) {
  const body = Buffer.from(JSON.stringify({ u: userId, g: grants })).toString('base64url');
  return `${body}.${sign(body)}`;
}

function decodeGrants(token: string | undefined, userId: string): Grant[] {
  if (!token || typeof token !== 'string') return [];
  const [body, sig] = token.split('.');
  if (!body || !sig) return [];
  const expected = sign(body);
  if (expected.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return [];
  try {
    const j = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (j.u !== userId || !Array.isArray(j.g)) return [];
    const now = Math.floor(Date.now() / 1000);
    return (j.g as Grant[]).filter((g) => g && typeof g.i === 'string' && typeof g.f === 'string' && g.e > now);
  } catch { return []; }
}

export function grantsOf(req: Request, userId: string): Map<string, string> {
  const raw = (req.headers['x-unlock-token'] as string | undefined) || req.cookies?.[UNLOCK_COOKIE];
  return new Map(decodeGrants(raw, userId).map((g) => [g.i, g.f]));
}

export function issueGrant(req: Request, res: Response, userId: string, itemId: string, hash: string) {
  const now = Math.floor(Date.now() / 1000);
  const existing = decodeGrants((req.headers['x-unlock-token'] as string | undefined) || req.cookies?.[UNLOCK_COOKIE], userId).filter((g) => g.i !== itemId);
  const grants = [...existing, { i: itemId, f: pinFp(hash), e: now + UNLOCK_TTL_SEC }].slice(-40);
  const token = encodeGrants(userId, grants);
  res.cookie(UNLOCK_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: config.isProd, path: '/api', maxAge: UNLOCK_TTL_SEC * 1000 });
  return { token, expiresAt: new Date((now + UNLOCK_TTL_SEC) * 1000).toISOString() };
}

export function clearGrants(res: Response) {
  res.clearCookie(UNLOCK_COOKIE, { path: '/api' });
}

// ---------- brute-force guard for PIN attempts ----------
const attempts = new Map<string, { n: number; until: number; first: number }>();
export function guardAttempt(userId: string, itemId: string) {
  const k = `${userId}:${itemId}`;
  const a = attempts.get(k);
  const now = Date.now();
  if (a && a.until > now) throw new HttpError(429, 'Too many wrong PIN attempts — try again in a few minutes', 'pin_rate_limited');
  return {
    fail() {
      const cur = attempts.get(k);
      const fresh = !cur || now - cur.first > 10 * 60_000;
      const n = fresh ? 1 : cur!.n + 1;
      attempts.set(k, { n, first: fresh ? now : cur!.first, until: n >= 5 ? now + 5 * 60_000 : 0 });
      if (attempts.size > 5000) attempts.clear();
    },
    ok() { attempts.delete(k); },
  };
}

// ---------- effective lock state ----------
export interface FolderLock { id: string; parent_id: string | null; name: string; is_locked: boolean; lock_pin_hash: string | null }

export async function folderLocks(userId: string): Promise<Map<string, FolderLock>> {
  const rows = await query<FolderLock>('select id, parent_id, name, is_locked, lock_pin_hash from folders where user_id=$1', [userId]);
  return new Map(rows.map((r) => [r.id, r]));
}

function ancestors(map: Map<string, FolderLock>, folderId: string | null) {
  const out: FolderLock[] = [];
  const seen = new Set<string>();
  let cur = folderId ? map.get(folderId) : undefined;
  while (cur && !seen.has(cur.id)) { out.push(cur); seen.add(cur.id); cur = cur.parent_id ? map.get(cur.parent_id) : undefined; }
  return out;
}

interface Lockable { id: string; is_locked?: boolean; lock_pin_hash?: string | null; folder_id?: string | null; parent_id?: string | null }

export interface LockState {
  /** item itself is locked */
  self: boolean;
  /** item or a parent folder is locked → no rename / move / trash */
  locked: boolean;
  /** PIN-protected items in the chain (item first) */
  pins: { id: string; kind: 'file' | 'folder'; fp: string }[];
}

export function lockState(item: Lockable, kind: 'file' | 'folder', map: Map<string, FolderLock>): LockState {
  const chain = ancestors(map, kind === 'file' ? item.folder_id ?? null : item.parent_id ?? null);
  const pins: LockState['pins'] = [];
  if (item.lock_pin_hash) pins.push({ id: item.id, kind, fp: pinFp(item.lock_pin_hash) });
  for (const f of chain) if (f.lock_pin_hash) pins.push({ id: f.id, kind: 'folder', fp: pinFp(f.lock_pin_hash) });
  return { self: !!item.is_locked, locked: !!item.is_locked || chain.some((f) => f.is_locked), pins };
}

/** First PIN in the chain that hasn't been unlocked in this session, or null when access is allowed. */
export function missingPin(state: LockState, grants: Map<string, string>) {
  return state.pins.find((p) => grants.get(p.id) !== p.fp) ?? null;
}

export async function assertContentAccess(req: Request, userId: string, file: Lockable) {
  if (!file.lock_pin_hash && !file.folder_id) return;
  const map = await folderLocks(userId);
  const miss = missingPin(lockState(file, 'file', map), grantsOf(req, userId));
  if (miss) throw new HttpError(423, 'This item is protected with a PIN', `pin_required:${miss.kind}:${miss.id}`);
}

/** Throws 423 if any of the files/folders (or a parent folder) is locked. */
export async function assertMutable(userId: string, files: Lockable[], folders: Lockable[] = []) {
  if (!files.length && !folders.length) return;
  const map = await folderLocks(userId);
  for (const f of files) if (lockState(f, 'file', map).locked) throw new HttpError(423, 'This file is locked — unlock it first', 'locked');
  for (const f of folders) if (lockState(f, 'folder', map).locked) throw new HttpError(423, 'This folder is locked — unlock it first', 'locked');
}

/** Moving something INTO a locked folder changes the folder's contents, so that's blocked too. */
export async function assertTargetFolderOpen(userId: string, folderId: string | null) {
  if (!folderId) return;
  const map = await folderLocks(userId);
  const f = map.get(folderId);
  if (f && lockState(f, 'folder', map).locked) throw new HttpError(423, 'The destination folder is locked', 'locked');
}

/** Ids of files the request may NOT read (PIN not entered). */
export async function blockedFileIds(req: Request, userId: string, files: Lockable[]): Promise<Set<string>> {
  const map = await folderLocks(userId);
  const grants = grantsOf(req, userId);
  return new Set(files.filter((f) => missingPin(lockState(f, 'file', map), grants)).map((f) => f.id));
}

/** Ids of files (from a set of ids) the request may not read. */
export async function blockedAmong(req: Request, userId: string, fileIds: string[]): Promise<Set<string>> {
  if (!fileIds.length) return new Set();
  const rows = await query('select id, folder_id, is_locked, lock_pin_hash from files where user_id=$1 and id = any($2::uuid[])', [userId, fileIds]);
  return blockedFileIds(req, userId, rows);
}

/** True when a file (or one of its folders) has a PIN — such files are never served publicly. */
export async function pinProtected(userId: string, file: Lockable): Promise<boolean> {
  if (file.lock_pin_hash) return true;
  if (!file.folder_id) return false;
  return lockState(file, 'file', await folderLocks(userId)).pins.length > 0;
}

/** Annotate rows for the client and strip secret hashes. */
export function presentLock<T extends Record<string, any>>(row: T, kind: 'file' | 'folder', map: Map<string, FolderLock>, grants: Map<string, string>) {
  const { lock_pin_hash, ...rest } = row;
  const st = lockState(row as any, kind, map);
  const miss = missingPin(st, grants);
  return { ...rest, is_locked: !!row.is_locked, has_pin: !!lock_pin_hash, locked_effective: st.locked, pin_required: !!miss, pin_target: miss ? { id: miss.id, kind: miss.kind } : null };
}
