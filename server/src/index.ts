import fs from 'node:fs';
import { config } from './config.js';
import { createApp } from './app.js';
import { migrate } from './db/migrate.js';
import { closePool } from './db/pool.js';

import sharp from 'sharp';
sharp.concurrency(1);
sharp.cache({ memory: 32, files: 0, items: 50 });

async function main() {
  fs.mkdirSync(config.cacheDir, { recursive: true });
  fs.mkdirSync(config.tmpDir, { recursive: true });
  if (config.databaseUrl) {
    for (let attempt = 1; ; attempt++) {
      try { await migrate(); console.log('[db] schema ready'); break; } catch (e) {
        console.error(`[db] migration attempt ${attempt} failed:`, (e as Error).message);
        if (attempt >= 10) throw e;
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  } else {
    console.warn('[db] DATABASE_URL is not set — API calls that need the database will return 503');
  }
  if (config.s3.enabled) {
    const endpoint = config.s3.endpoint.replace(/^https?:\/\//, '');
    console.log(`[storage] S3-compatible object storage enabled (bucket=${config.s3.bucket}, endpoint=${endpoint}, region=${config.s3.region})`);
    console.log(`[storage] per-user quota ${Math.round(config.defaultQuotaBytes / 1073741824)} GB, max file ${Math.round(config.maxUploadBytes / 1048576)} MB`);
    try {
      const { createConfiguredS3Store } = await import('./lib/s3.js');
      const store = createConfiguredS3Store(config.s3);
      await store?.ping();
      console.log('[storage] S3/R2 bucket reachable');
    } catch (e) {
      console.error('[storage] S3/R2 HeadBucket failed — uploads to object storage will error until credentials/bucket are fixed:', (e as Error).message);
    }
  } else {
    console.log('[storage] PostgreSQL bytea backend (set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY to use R2/B2/S3)');
  }
  const app = createApp();
  const server = app.listen(config.port, () => console.log(`MYSPACE STUDIO listening on :${config.port}`));
  server.requestTimeout = 0; // long uploads/downloads
  server.headersTimeout = 120000;
  const shutdown = () => { server.close(); closePool().finally(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((e) => { console.error(e); process.exit(1); });
