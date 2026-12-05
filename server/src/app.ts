import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import compression from 'compression';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { HttpError } from './lib/http.js';
import { authRouter } from './routes/auth.js';
import { libraryRouter } from './routes/library.js';
import { uploadsRouter } from './routes/uploads.js';
import { mediaRouter } from './routes/media.js';
import { locksRouter } from './routes/locks.js';
import { ideasRouter } from './routes/ideas.js';
import { studioRouter } from './routes/studio.js';
import { jobsRouter } from './routes/jobs.js';
import { downloadsRouter } from './routes/downloads.js';
import { publicRouter } from './routes/public.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'img-src': ["'self'", 'data:', 'blob:'],
        'media-src': ["'self'", 'blob:'],
        'frame-src': ["'self'", 'blob:'],
        'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        'script-src': ["'self'"],
        'connect-src': ["'self'"],
        'object-src': ["'self'"],
        'upgrade-insecure-requests': config.isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
    frameguard: { action: 'sameorigin' },
  }));
  // compress JSON/HTML only (media is already compressed and needs Range)
  app.use(compression({ filter: (req, res) => /json|html|javascript|css|svg|text/.test(String(res.getHeader('Content-Type') || '')) }));
  app.use(cookieParser());
  const smallJson = express.json({ limit: '1mb' });
  const studioJson = express.json({ limit: '10mb' });
  app.use((req, res, next) => (req.path.startsWith('/api/studio/') ? studioJson : smallJson)(req, res, next));

  app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  app.get('/api/config', (_req, res) => res.json({
    name: 'MYSPACE STUDIO', maxUploadBytes: config.maxUploadBytes, chunkSize: config.uploadChunkBytes, defaultQuotaBytes: config.defaultQuotaBytes,
    storage: config.s3.enabled ? 's3' : 'postgres',
  }));

  app.use('/api', publicRouter);
  app.use('/api', authRouter);
  app.use('/api', uploadsRouter);
  app.use('/api', mediaRouter);
  app.use('/api', jobsRouter);
  app.use('/api', locksRouter);
  app.use('/api', ideasRouter);
  app.use('/api', studioRouter);
  app.use('/api', downloadsRouter);
  app.use('/api', libraryRouter);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found', code: 'not_found' }));

  // Built React app + SPA fallback
  if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
    app.use(express.static(config.clientDist, {
      index: false,
      setHeaders: (res, p) => { if (/\/assets\//.test(p)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); },
    }));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(config.clientDist, 'index.html'));
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) { res.destroy(); return; }
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
    if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File too large', code: 'too_large' });
    if (err?.code === 'LIMIT_FILE_COUNT' || err?.code === 'LIMIT_UNEXPECTED_FILE') return res.status(400).json({ error: 'Too many files', code: 'too_many_files' });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body', code: 'bad_json' });
    if (err?.status === 404) return res.status(404).json({ error: err.message || 'Not found' });
    if (err?.code === '23505') return res.status(409).json({ error: 'Already exists', code: 'conflict' });
    if (err?.code === '22P02') return res.status(400).json({ error: 'Invalid input', code: 'bad_input' });
    if (/DATABASE_URL is not configured/.test(err?.message)) return res.status(503).json({ error: 'Database is not configured', code: 'no_database' });
    console.error('[error]', req.method, req.path, err);
    res.status(500).json({ error: 'Internal server error', code: 'internal' });
  });
  return app;
}
