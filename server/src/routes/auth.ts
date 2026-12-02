import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import fsp from 'node:fs/promises';
import { one, query, tx } from '../db/pool.js';
import { hashPassword, verifyPassword, signJwt, randomToken, sha256Hex } from '../lib/auth.js';
import { ah, HttpError, str } from '../lib/http.js';
import { COOKIE, requireAuth, uid } from '../middleware/auth.js';
import { config } from '../config.js';
import { quotaInfo } from '../lib/quota.js';
import { storage } from '../lib/storage.js';
import { sendMail, mailConfigured } from '../lib/mailer.js';
import { logActivity } from '../lib/activity.js';
import { imageThumbnail } from '../lib/media.js';
import { workPath } from '../lib/ingest.js';
import { cancelUserJobs } from '../lib/jobs.js';

export const authRouter = Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME_RE = /^[a-z0-9_.]{3,30}$/;

const USER_COLS = `id, email, username, display_name, bio, avatar_blob_id, storage_quota_bytes, theme, language,
  default_file_visibility, is_public_profile, created_at, updated_at`;

function presentUser(u: any) {
  const { avatar_blob_id, ...rest } = u;
  return { ...rest, avatar_url: avatar_blob_id ? `/api/public/avatar/${u.id}?v=${String(avatar_blob_id).slice(0, 8)}` : null };
}

function setSession(res: Response, userId: string, tv: number) {
  const token = signJwt(userId, tv);
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: config.jwtTtlSeconds * 1000, path: '/',
  });
  return token;
}

function validPassword(p: unknown) {
  if (typeof p !== 'string' || p.length < 8) throw new HttpError(400, 'Password must be at least 8 characters', 'weak_password');
  if (p.length > 200) throw new HttpError(400, 'Password is too long');
  return p;
}

function normUsername(v: unknown) {
  const u = str(v, 'username', { min: 3, max: 30 }).toLowerCase();
  if (!USERNAME_RE.test(u)) throw new HttpError(400, 'Username may only contain a-z, 0-9, _ and .', 'invalid_username');
  return u;
}

// Simple in-memory rate limit for auth endpoints
const hits = new Map<string, { n: number; t: number }>();
function rateLimit(key: string, max = 20, windowMs = 10 * 60 * 1000) {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || now - h.t > windowMs) { hits.set(key, { n: 1, t: now }); return; }
  h.n++;
  if (h.n > max) throw new HttpError(429, 'Too many attempts, please try again later', 'rate_limited');
}
const ipOf = (req: Request) => (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0].trim() || req.ip || 'ip';

authRouter.get('/auth/username-available', ah(async (req, res) => {
  let u: string;
  try { u = normUsername(req.query.u); } catch { return res.json({ available: false, valid: false }); }
  const r = await one('select 1 from users where username=$1', [u]);
  res.json({ available: !r, valid: true });
}));

authRouter.post('/auth/signup', ah(async (req, res) => {
  rateLimit(`signup:${ipOf(req)}`, 15);
  const email = str(req.body?.email, 'email', { max: 254 }).toLowerCase();
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Invalid email address', 'invalid_email');
  const password = validPassword(req.body?.password);
  const username = normUsername(req.body?.username);
  const displayName = str(req.body?.displayName, 'displayName', { max: 80 });
  const language = req.body?.language === 'en' ? 'en' : 'ar';
  if (await one('select 1 from users where email=$1', [email])) throw new HttpError(409, 'Email is already registered', 'email_taken');
  if (await one('select 1 from users where username=$1', [username])) throw new HttpError(409, 'Username is already taken', 'username_taken');
  const user = await one(
    `insert into users (email, password_hash, username, display_name, storage_quota_bytes, language) values ($1,$2,$3,$4,$5,$6) returning ${USER_COLS}, token_version`,
    [email, hashPassword(password), username, displayName, config.defaultQuotaBytes, language]);
  const token = setSession(res, user.id, user.token_version);
  await logActivity(user.id, 'signup', 'account', user.id, username);
  delete user.token_version;
  res.status(201).json({ token, user: presentUser(user) });
}));

authRouter.post('/auth/login', ah(async (req, res) => {
  rateLimit(`login:${ipOf(req)}`, 30);
  const id = str(req.body?.email, 'email', { max: 254 }).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const u = await one(`select ${USER_COLS}, password_hash, token_version from users where email=$1 or username=$1`, [id]);
  if (!u || !verifyPassword(password, u.password_hash)) throw new HttpError(401, 'Incorrect email or password', 'invalid_credentials');
  const token = setSession(res, u.id, u.token_version);
  delete u.password_hash; delete u.token_version;
  await logActivity(u.id, 'login', 'account', u.id, u.username);
  res.json({ token, user: presentUser(u) });
}));

authRouter.post('/auth/logout', (req, res) => {
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});

authRouter.post('/auth/forgot', ah(async (req, res) => {
  rateLimit(`forgot:${ipOf(req)}`, 8);
  const email = str(req.body?.email, 'email', { max: 254 }).toLowerCase();
  const u = await one<{ id: string; display_name: string }>('select id, display_name from users where email=$1', [email]);
  let delivered = false;
  if (u) {
    const token = randomToken(32);
    await query(`insert into password_resets (user_id, token_hash, expires_at) values ($1,$2, now() + interval '1 hour')`, [u.id, sha256Hex(token)]);
    const base = config.publicUrl || `${req.protocol}://${req.get('host')}`;
    const link = `${base}/reset-password?token=${encodeURIComponent(token)}`;
    if (mailConfigured()) {
      try {
        delivered = await sendMail(email, 'MYSPACE STUDIO — Reset your password',
          `Hello ${u.display_name},\n\nUse this link within 1 hour to set a new password:\n${link}\n\nIf you didn't request this, ignore this email.`);
      } catch (e) { console.error('[mail] failed', (e as Error).message); }
    } else {
      console.log(`[password-reset] email delivery not configured; one-time reset link for ${email}: ${link}`);
    }
  }
  // Same answer whether or not the email exists (no account enumeration)
  res.json({ ok: true, emailDelivery: mailConfigured() ? 'smtp' : 'not_configured', delivered: mailConfigured() ? undefined : false });
}));

authRouter.post('/auth/reset', ah(async (req, res) => {
  rateLimit(`reset:${ipOf(req)}`, 20);
  const token = str(req.body?.token, 'token', { max: 200 });
  const password = validPassword(req.body?.password);
  const r = await one<{ id: string; user_id: string }>(
    'select id, user_id from password_resets where token_hash=$1 and used_at is null and expires_at > now()', [sha256Hex(token)]);
  if (!r) throw new HttpError(400, 'This reset link is invalid or has expired', 'invalid_token');
  const u = await tx(async (c) => {
    await c.query('update password_resets set used_at=now() where id=$1', [r.id]);
    const x = await c.query('update users set password_hash=$2, token_version=token_version+1, updated_at=now() where id=$1 returning id, token_version', [r.user_id, hashPassword(password)]);
    return x.rows[0];
  });
  await logActivity(u.id, 'password_reset', 'account', u.id, null);
  const t = setSession(res, u.id, u.token_version);
  res.json({ ok: true, token: t });
}));

// ---------- current user ----------
authRouter.get('/me', requireAuth, ah(async (req, res) => {
  const u = await one(`select ${USER_COLS} from users where id=$1`, [uid(req)]);
  res.json({ user: presentUser(u), storage: await quotaInfo(uid(req)) });
}));

authRouter.patch('/me', requireAuth, ah(async (req, res) => {
  const b = req.body ?? {};
  const sets: string[] = []; const vals: unknown[] = [uid(req)];
  const add = (col: string, v: unknown) => { vals.push(v); sets.push(`${col}=$${vals.length}`); };
  if (b.displayName !== undefined) add('display_name', str(b.displayName, 'displayName', { max: 80 }));
  if (b.bio !== undefined) add('bio', str(b.bio, 'bio', { max: 500, optional: true, min: 0 }));
  if (b.username !== undefined) {
    const u = normUsername(b.username);
    const ex = await one('select id from users where username=$1 and id<>$2', [u, uid(req)]);
    if (ex) throw new HttpError(409, 'Username is already taken', 'username_taken');
    add('username', u);
  }
  if (b.theme !== undefined) add('theme', b.theme === 'light' ? 'light' : 'dark');
  if (b.language !== undefined) add('language', b.language === 'en' ? 'en' : 'ar');
  if (b.defaultFileVisibility !== undefined) add('default_file_visibility', b.defaultFileVisibility === 'public' ? 'public' : 'private');
  if (b.isPublicProfile !== undefined) add('is_public_profile', !!b.isPublicProfile);
  if (!sets.length) throw new HttpError(400, 'Nothing to update');
  const u = await one(`update users set ${sets.join(', ')}, updated_at=now() where id=$1 returning ${USER_COLS}`, vals);
  await logActivity(uid(req), 'profile_update', 'account', uid(req), u.username);
  res.json({ user: presentUser(u) });
}));

const avatarUpload = multer({ dest: config.tmpDir, limits: { fileSize: 8 * 1024 * 1024, files: 1 } });

authRouter.post('/me/avatar', requireAuth, avatarUpload.single('avatar'), ah(async (req, res) => {
  const f = req.file;
  if (!f) throw new HttpError(400, 'No image uploaded');
  const out = await workPath('.jpg');
  try {
    if (!/^image\//.test(f.mimetype)) throw new HttpError(400, 'Avatar must be an image');
    try { await imageThumbnail(f.path, out); } catch { throw new HttpError(400, 'Unsupported image format'); }
    const blob = await storage.putFile(uid(req), out, 'avatar');
    const old = await one<{ avatar_blob_id: string | null }>('select avatar_blob_id from users where id=$1', [uid(req)]);
    const u = await one(`update users set avatar_blob_id=$2, updated_at=now() where id=$1 returning ${USER_COLS}`, [uid(req), blob.id]);
    if (old?.avatar_blob_id) await storage.remove([old.avatar_blob_id]);
    res.json({ user: presentUser(u) });
  } finally {
    await fsp.rm(f.path, { force: true }); await fsp.rm(out, { force: true });
  }
}));

authRouter.delete('/me/avatar', requireAuth, ah(async (req, res) => {
  const old = await one<{ avatar_blob_id: string | null }>('select avatar_blob_id from users where id=$1', [uid(req)]);
  const u = await one(`update users set avatar_blob_id=null, updated_at=now() where id=$1 returning ${USER_COLS}`, [uid(req)]);
  if (old?.avatar_blob_id) await storage.remove([old.avatar_blob_id]);
  res.json({ user: presentUser(u) });
}));

authRouter.post('/me/password', requireAuth, ah(async (req, res) => {
  const current = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const next = validPassword(req.body?.newPassword);
  const u = await one('select password_hash from users where id=$1', [uid(req)]);
  if (!verifyPassword(current, u.password_hash)) throw new HttpError(400, 'Current password is incorrect', 'invalid_credentials');
  const r = await one('update users set password_hash=$2, token_version=token_version+1, updated_at=now() where id=$1 returning token_version', [uid(req), hashPassword(next)]);
  const token = setSession(res, uid(req), r.token_version);
  await logActivity(uid(req), 'password_change', 'account', uid(req), null);
  res.json({ ok: true, token });
}));

authRouter.delete('/me', requireAuth, ah(async (req, res) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const u = await one('select password_hash from users where id=$1', [uid(req)]);
  if (!verifyPassword(password, u.password_hash)) throw new HttpError(400, 'Password is incorrect', 'invalid_credentials');
  cancelUserJobs(uid(req));
  const blobIds = (await query<{ id: string }>('select id from blobs where owner_id=$1', [uid(req)])).map((r) => r.id);
  await tx(async (c) => {
    // invalidate every session first, then remove all data (blobs/file_blobs/files/folders/... cascade)
    await c.query('update users set token_version=token_version+1 where id=$1', [uid(req)]);
    await c.query('delete from file_blobs where owner_id=$1', [uid(req)]);
    await c.query('delete from users where id=$1', [uid(req)]);
  });
  await storage.remove(blobIds).catch(() => {});
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
}));
