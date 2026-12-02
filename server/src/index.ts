import fs from 'node:fs';
import { config } from './config.js';
import { createApp } from './app.js';
import { migrate } from './db/migrate.js';
import { closePool } from './db/pool.js';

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
  const app = createApp();
  const server = app.listen(config.port, () => console.log(`MYSPACE STUDIO listening on :${config.port}`));
  server.requestTimeout = 0; // long uploads/downloads
  server.headersTimeout = 120000;
  const shutdown = () => { server.close(); closePool().finally(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((e) => { console.error(e); process.exit(1); });
