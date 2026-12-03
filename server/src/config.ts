import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { resolveDefaultQuotaBytes, resolveMaxUploadBytes, s3EnabledFrom, GB, MB } from './lib/limits.js';
export { resolveDefaultQuotaBytes, resolveMaxUploadBytes, s3EnabledFrom, GB, MB, LEGACY_PG_QUOTA_BYTES, LEGACY_PG_MAX_FILE_BYTES } from './lib/limits.js';

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
};

const isProd = process.env.NODE_ENV === 'production';

let jwtSecret = process.env.JWT_SECRET || '';
if (!jwtSecret) {
  if (isProd) console.warn('[config] JWT_SECRET is not set — generating an ephemeral secret (sessions reset on restart).');
  jwtSecret = crypto.randomBytes(48).toString('hex');
}

export const config = {
  isProd,
  port: num(process.env.PORT, 3000),
  databaseUrl: process.env.DATABASE_URL || '',
  jwtSecret,
  jwtTtlSeconds: num(process.env.JWT_TTL_SECONDS, 60 * 60 * 24 * 30),
  defaultQuotaBytes: resolveDefaultQuotaBytes(),
  maxUploadBytes: resolveMaxUploadBytes(),
  uploadChunkBytes: num(process.env.UPLOAD_CHUNK_BYTES, 4 * MB),
  blobChunkBytes: num(process.env.BLOB_CHUNK_BYTES, 1 * MB),
  cacheDir: process.env.CACHE_DIR || path.join(os.tmpdir(), 'myspace-cache'),
  cacheMaxBytes: num(process.env.CACHE_MAX_BYTES, 2 * GB),
  tmpDir: process.env.WORK_DIR || path.join(os.tmpdir(), 'myspace-work'),
  jobConcurrency: num(process.env.JOB_CONCURRENCY, 1),
  publicUrl: (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, ''),
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: num(process.env.SMTP_PORT, 587),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || '',
  },
  clientDist: process.env.CLIENT_DIST || path.resolve(process.cwd(), '../client/dist'),
  s3: {
    enabled: s3EnabledFrom(),
    endpoint: (process.env.S3_ENDPOINT || '').replace(/\/$/, ''),
    accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
    bucket: process.env.S3_BUCKET || '',
    region: process.env.S3_REGION || 'auto',
  },
};
