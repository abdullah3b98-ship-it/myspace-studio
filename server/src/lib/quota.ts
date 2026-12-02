import { one } from '../db/pool.js';
import { storage } from './storage.js';
import { HttpError } from './http.js';

export async function quotaInfo(userId: string) {
  const u = await one<{ storage_quota_bytes: number }>('select storage_quota_bytes from users where id=$1', [userId]);
  const used = await storage.usage(userId);
  const quota = Number(u?.storage_quota_bytes ?? 0);
  return { used, quota, remaining: Math.max(0, quota - used) };
}

export async function assertQuota(userId: string, incoming: number) {
  const q = await quotaInfo(userId);
  if (q.used + incoming > q.quota) {
    throw new HttpError(413, `Storage quota exceeded (${Math.round(q.remaining / 1048576)} MB remaining)`, 'quota_exceeded');
  }
  return q;
}
