export const GB = 1024 * 1024 * 1024;
export const MB = 1024 * 1024;

/** Quotas used when files lived in the 1 GB Postgres database. Bumped automatically once S3/R2 is configured. */
export const LEGACY_PG_QUOTA_BYTES = [500 * MB, 1 * GB] as const;
/** Per-file caps used under the Postgres backend (Render free plan used 200 MB). */
export const LEGACY_PG_MAX_FILE_BYTES = [200 * MB, 500 * MB] as const;

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
};

export function s3EnabledFrom(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!(env.S3_ENDPOINT && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY && env.S3_BUCKET);
}

export function resolveDefaultQuotaBytes(env: NodeJS.ProcessEnv = process.env): number {
  const s3 = s3EnabledFrom(env);
  const fallback = s3 ? 10 * GB : 1 * GB;
  if (env.DEFAULT_STORAGE_QUOTA_BYTES) return num(env.DEFAULT_STORAGE_QUOTA_BYTES, fallback);
  if (env.STORAGE_QUOTA_BYTES) {
    const n = num(env.STORAGE_QUOTA_BYTES, fallback);
    if (s3 && (LEGACY_PG_QUOTA_BYTES as readonly number[]).includes(n)) return fallback;
    return n;
  }
  return fallback;
}

export function resolveMaxUploadBytes(env: NodeJS.ProcessEnv = process.env): number {
  const s3 = s3EnabledFrom(env);
  const fallback = s3 ? 2 * GB : 500 * MB;
  if (env.MAX_FILE_SIZE_BYTES) return num(env.MAX_FILE_SIZE_BYTES, fallback);
  if (env.MAX_UPLOAD_BYTES) {
    const n = num(env.MAX_UPLOAD_BYTES, fallback);
    if (s3 && (LEGACY_PG_MAX_FILE_BYTES as readonly number[]).includes(n)) return fallback;
    return n;
  }
  return fallback;
}
