/**
 * Pro Suite tests: file locking, Ideas, Studio projects, DOCX/PPTX/HTML/PDF exports,
 * custom-quality FFmpeg export, video editor and Slides → MP4 (incl. repeat/loop).
 * Pure-function tests always run; the API flow needs TEST_DATABASE_URL (database is reset!).
 */
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

const DB = process.env.TEST_DATABASE_URL || '';
process.env.DATABASE_URL = DB;
process.env.JWT_SECRET = 'test-secret-' + Math.random();
process.env.CACHE_DIR = path.join(os.tmpdir(), `ms-cache-studio-${process.pid}`);
for (const k of ['S3_ENDPOINT', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_BUCKET']) delete process.env[k];

let server: Server; let base = ''; let tmp = '';

before(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ms-studio-'));
  if (DB) {
    const { getPool } = await import('../src/db/pool.js');
    await getPool().query('drop schema public cascade; create schema public;');
    const { migrate } = await import('../src/db/migrate.js');
    await migrate();
  }
  const { createApp } = await import('../src/app.js');
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  server?.close();
  if (DB) { const { closePool } = await import('../src/db/pool.js'); await closePool(); }
  await fs.rm(tmp, { recursive: true, force: true });
  await fs.rm(process.env.CACHE_DIR!, { recursive: true, force: true });
});

async function api(method: string, url: string, { token, body, form, raw, headers: extra }: { token?: string; body?: unknown; form?: FormData; raw?: boolean; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...(extra || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + url, { method, headers, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  if (raw) return { status: r.status, res: r, json: null as any, buf: Buffer.from(await r.arrayBuffer()) };
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json, res: r, buf: Buffer.alloc(0) };
}

async function waitJob(token: string, id: string, timeoutMs = 120000) {
  const t0 = Date.now();
  for (;;) {
    const r = await api('GET', `/api/jobs/${id}`, { token });
    if (['completed', 'failed', 'canceled'].includes(r.json.job.status)) return r.json.job;
    if (Date.now() - t0 > timeoutMs) throw new Error('job timeout');
    await new Promise((res) => setTimeout(res, 300));
  }
}

async function unzipList(buf: Buffer) {
  const file = path.join(tmp, `z-${Math.random()}.zip`);
  await fs.writeFile(file, buf);
  const { execFileSync } = await import('node:child_process');
  return { list: execFileSync('unzip', ['-Z1', file]).toString().split('\n').filter(Boolean), read: (entry: string) => execFileSync('unzip', ['-p', file, entry]).toString() };
}

// ---------------------------------------------------------------- pure functions
describe('studio helpers', () => {
  test('repeat modes → plays & slide duration', async () => {
    const { playsOf } = await import('../src/lib/studio/types.js');
    const { mediaTiming, slideDuration } = await import('../src/lib/studio/ffmpeg.js');
    assert.equal(playsOf({ repeatMode: 'once' }), 1);
    assert.equal(playsOf({ repeatMode: 'infinite' }), Infinity);
    assert.equal(playsOf({ repeatMode: 'count', repeatCount: 3 }), 3);
    assert.equal(playsOf({ loop: true }), Infinity, 'legacy loop flag');
    const t = mediaTiming({ startTimeSec: 1, endTimeSec: 3, srcDuration: 10, repeatMode: 'count', repeatCount: 3, playbackTrigger: 'delay', delaySec: 2 });
    assert.deepEqual([t.clip, t.plays, t.delay, t.total], [2, 3, 2, 6]);
    const base = { type: 'video', x: 0, y: 0, w: 10, h: 10, path: '', hasAudio: false, hasVideo: true } as any;
    assert.equal(slideDuration({ duration: 3, media: [{ ...base, srcDuration: 2, repeatMode: 'count', repeatCount: 4 }] }), 8, 'slide stretches to fit N plays');
    assert.equal(slideDuration({ duration: 3, media: [{ ...base, srcDuration: 2, repeatMode: 'infinite' }] }), 3, 'infinite fills the slide');
  });
  test('custom quality scale filter', async () => {
    const { customScaleFilter, normalizeCustomVideo } = await import('../src/lib/studio/ffmpeg.js');
    assert.equal(customScaleFilter(normalizeCustomVideo({ width: 641 })), 'scale=642:-2');
    assert.match(customScaleFilter(normalizeCustomVideo({ width: 800, height: 600 })), /force_original_aspect_ratio=decrease/);
    assert.equal(customScaleFilter(normalizeCustomVideo({ width: 800, height: 600, keepAspect: false })), 'scale=800:600,setsar=1');
    const o = normalizeCustomVideo({ crf: 99, fps: 500, bitrateKbps: 1, format: 'webm' });
    assert.deepEqual([o.crf, o.fps, o.bitrateKbps, o.format], [63, 120, 50, 'webm']);
  });
  test('DOCX builder: headings, lists, tables, Arabic', async () => {
    const { buildDocx } = await import('../src/lib/studio/docx.js');
    const buf = await buildDocx({ version: 1, dir: 'rtl', html: '<h1>عنوان</h1><p><b>bold</b> <span style="color:#ff0000">red</span></p><ul><li>one<ul><li>nested</li></ul></li></ul><ol><li>first</li></ol><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table><div class="callout">note</div>' }, 'T', async () => null);
    const z = await unzipList(buf);
    assert.ok(z.list.includes('word/document.xml'));
    const xml = z.read('word/document.xml');
    for (const s of ['عنوان', 'bold', 'nested', 'first', '<w:tbl>', 'FF0000', 'note']) assert.ok(xml.includes(s), s);
    assert.ok(xml.includes('<w:bidi'), 'RTL paragraphs');
  });
});

// ---------------------------------------------------------------- API flow
describe('pro suite flow (Postgres)', { skip: !DB && 'TEST_DATABASE_URL not set' }, () => {
  let A = ''; let B = ''; let videoId = ''; let video2Id = ''; let imageId = ''; let audioId = ''; let folderId = ''; let bImageId = '';

  test('setup: users + media', async () => {
    A = (await api('POST', '/api/auth/signup', { body: { email: 'amy@example.com', password: 'amypass123', username: 'amy', displayName: 'Amy' } })).json.token;
    B = (await api('POST', '/api/auth/signup', { body: { email: 'ben@example.com', password: 'benpass123', username: 'ben', displayName: 'Ben' } })).json.token;
    assert.ok(A && B);
    const { generateTestVideo, generateTestAudio } = await import('../src/lib/media.js');
    const sharp = (await import('sharp')).default;
    const v = path.join(tmp, 'clip.mp4'); const v2 = path.join(tmp, 'clip2.mp4'); const au = path.join(tmp, 'tone.wav'); const im = path.join(tmp, 'pic.png');
    await generateTestVideo(v, { width: 640, height: 360, seconds: 2 });
    await generateTestVideo(v2, { width: 320, height: 240, seconds: 1, audio: false });
    await generateTestAudio(au, 3);
    await sharp({ create: { width: 200, height: 120, channels: 3, background: '#22c55e' } }).png().toFile(im);
    const form = new FormData();
    for (const p of [v, v2, au, im]) form.append('files', new Blob([await fs.readFile(p)]), path.basename(p));
    const r = await api('POST', '/api/uploads', { token: A, form });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const by = Object.fromEntries(r.json.files.map((x: any) => [x.name, x]));
    videoId = by['clip.mp4'].id; video2Id = by['clip2.mp4'].id; audioId = by['tone.wav'].id; imageId = by['pic.png'].id;
    folderId = (await api('POST', '/api/folders', { token: A, body: { name: 'Vault' } })).json.folder.id;
    const fb = new FormData(); fb.append('files', new Blob([await fs.readFile(im)]), 'bens.png');
    bImageId = (await api('POST', '/api/uploads', { token: B, form: fb })).json.files[0].id;
  });

  test('file lock with PIN: blocks edits & content until PIN is entered', async () => {
    assert.equal((await api('POST', `/api/files/${imageId}/lock`, { token: A, body: { pin: '12' } })).status, 400, 'PIN too short');
    assert.equal((await api('POST', `/api/files/${imageId}/lock`, { token: B, body: { pin: '1234' } })).status, 404, 'not owner');
    assert.equal((await api('POST', `/api/files/${imageId}/lock`, { token: A, body: { pin: '1234' } })).status, 200);
    assert.equal((await api('POST', `/api/files/${imageId}/lock`, { token: A, body: {} })).status, 409);
    const lib = await api('GET', '/api/library', { token: A });
    const f = lib.json.files.find((x: any) => x.id === imageId);
    assert.equal(f.is_locked, true); assert.equal(f.has_pin, true); assert.equal(f.pin_required, true); assert.equal(f.lock_pin_hash, undefined);
    assert.equal((await api('GET', `/api/files/${imageId}/content`, { token: A })).status, 423);
    assert.equal((await api('GET', `/api/files/${imageId}/thumb`, { token: A })).status, 423);
    assert.equal((await api('PATCH', `/api/files/${imageId}`, { token: A, body: { name: 'x.png' } })).status, 423);
    assert.equal((await api('PATCH', `/api/files/${imageId}`, { token: A, body: { folderId } })).status, 423);
    assert.equal((await api('POST', '/api/items/trash', { token: A, body: { fileIds: [imageId] } })).status, 423);
    assert.equal((await api('POST', '/api/files/bulk', { token: A, body: { fileIds: [imageId], action: 'move', folderId } })).status, 423);
    assert.equal((await api('POST', '/api/downloads/zip', { token: A, body: { fileIds: [imageId] } })).status, 423);
    assert.equal((await api('POST', `/api/files/${imageId}/copy`, { token: A, body: {} })).status, 423);
    assert.equal((await api('PATCH', `/api/files/${imageId}`, { token: A, body: { isFavorite: true } })).status, 200, 'favoriting is still allowed');
    assert.equal((await api('POST', `/api/files/${imageId}/verify-pin`, { token: A, body: { pin: '0000' } })).status, 403);
    const ok = await api('POST', `/api/files/${imageId}/verify-pin`, { token: A, body: { pin: '1234' } });
    assert.equal(ok.status, 200); assert.ok(ok.json.token);
    assert.match(ok.res.headers.get('set-cookie') || '', /ms_unlock=.*HttpOnly/i);
    const h = { 'x-unlock-token': ok.json.token };
    assert.equal((await api('GET', `/api/files/${imageId}/content`, { token: A, headers: h, raw: true })).status, 200);
    assert.equal((await api('GET', '/api/library', { token: A, headers: h })).json.files.find((x: any) => x.id === imageId).pin_required, false);
    // a grant can't be replayed by another user
    assert.equal((await api('GET', `/api/files/${imageId}/content`, { token: B, headers: h })).status, 404);
    assert.equal((await api('PATCH', `/api/files/${imageId}`, { token: A, headers: h, body: { name: 'x.png' } })).status, 423, 'still locked for edits');
    assert.equal((await api('POST', `/api/files/${imageId}/unlock`, { token: A, body: { pin: '9999' } })).status, 403);
    assert.equal((await api('POST', `/api/files/${imageId}/unlock`, { token: A, body: { pin: '1234' } })).status, 200);
    assert.equal((await api('GET', `/api/files/${imageId}/content`, { token: A, raw: true })).status, 200);
    assert.equal((await api('GET', `/api/files/${imageId}/content`, { token: A, headers: h, raw: true })).status, 200);
    assert.equal((await api('PATCH', `/api/files/${imageId}`, { token: A, body: { name: 'pic.png' } })).status, 200);
  });

  test('PIN brute force is rate-limited', async () => {
    await api('POST', `/api/files/${audioId}/lock`, { token: A, body: { pin: '4321' } });
    for (let i = 0; i < 5; i++) assert.equal((await api('POST', `/api/files/${audioId}/verify-pin`, { token: A, body: { pin: '0000' } })).status, 403);
    assert.equal((await api('POST', `/api/files/${audioId}/verify-pin`, { token: A, body: { pin: '4321' } })).status, 429);
    const { getPool } = await import('../src/db/pool.js');
    await getPool().query('update files set is_locked=false, lock_pin_hash=null where id=$1', [audioId]);
  });

  test('folder lock protects its contents', async () => {
    assert.equal((await api('PATCH', `/api/files/${video2Id}`, { token: A, body: { folderId } })).status, 200);
    assert.equal((await api('POST', `/api/folders/${folderId}/lock`, { token: A, body: {} })).status, 200);
    const lib = await api('GET', '/api/library', { token: A });
    assert.equal(lib.json.files.find((x: any) => x.id === video2Id).locked_effective, true);
    assert.equal(lib.json.folders.find((x: any) => x.id === folderId).is_locked, true);
    assert.equal((await api('POST', '/api/items/trash', { token: A, body: { fileIds: [video2Id] } })).status, 423);
    assert.equal((await api('POST', '/api/items/trash', { token: A, body: { folderIds: [folderId] } })).status, 423);
    assert.equal((await api('PATCH', `/api/folders/${folderId}`, { token: A, body: { name: 'Renamed' } })).status, 423);
    assert.equal((await api('PATCH', `/api/files/${audioId}`, { token: A, body: { folderId } })).status, 423, 'cannot drop files into a locked folder');
    assert.equal((await api('GET', `/api/files/${video2Id}/content`, { token: A, raw: true })).status, 200, 'no PIN → content stays readable');
    assert.equal((await api('POST', `/api/folders/${folderId}/unlock`, { token: A, body: {} })).status, 200);
    // folder with PIN: files inside need the folder's PIN; public share hides them
    await api('POST', `/api/folders/${folderId}/lock`, { token: A, body: { pin: '5555' } });
    const c = await api('GET', `/api/files/${video2Id}/content`, { token: A });
    assert.equal(c.status, 423); assert.match(c.json.code, new RegExp(`pin_required:folder:${folderId}`));
    const share = await api('POST', '/api/shares', { token: A, body: { fileId: video2Id } });
    assert.equal(share.status, 201);
    assert.equal((await api('GET', `/api/public/share/${share.json.share.token}`)).status, 404);
    const g = await api('POST', `/api/folders/${folderId}/verify-pin`, { token: A, body: { pin: '5555' } });
    assert.equal((await api('GET', `/api/files/${video2Id}/content`, { token: A, headers: { 'x-unlock-token': g.json.token }, raw: true })).status, 200);
    await api('POST', `/api/folders/${folderId}/unlock`, { token: A, body: { pin: '5555' } });
    await api('PATCH', `/api/files/${video2Id}`, { token: A, body: { folderId: null } });
  });

  test('ideas CRUD, filters, isolation and conversion', async () => {
    assert.equal((await api('POST', '/api/ideas', { token: A, body: {} })).status, 400, 'empty idea rejected');
    const c = await api('POST', '/api/ideas', { token: A, body: { title: 'خطة الرحلة', content: '- اليوم الأول\n- اليوم الثاني', color: 'blue', category: 'travel', tags: ['trip', 'summer'], checklist: [{ text: 'جواز السفر', done: true }, { text: 'Tickets' }], attachedFileIds: [imageId, videoId, bImageId] } });
    assert.equal(c.status, 201, JSON.stringify(c.json));
    const idea = c.json.idea;
    assert.deepEqual(idea.attached_file_ids.sort(), [imageId, videoId].sort(), "another user's file is dropped");
    assert.equal(idea.checklist.length, 2); assert.ok(idea.checklist[0].id);
    assert.equal((await api('POST', '/api/ideas', { token: A, body: { title: 'x', color: 'neon' } })).status, 400);
    await api('POST', '/api/ideas', { token: A, body: { title: 'Groceries', content: 'milk', category: 'home' } });
    assert.equal((await api('GET', '/api/ideas?q=الرحلة', { token: A })).json.ideas.length, 1);
    assert.equal((await api('GET', '/api/ideas?q=tickets', { token: A })).json.ideas.length, 1, 'checklist is searchable');
    assert.equal((await api('GET', '/api/ideas?tag=trip', { token: A })).json.ideas.length, 1);
    assert.equal((await api('GET', '/api/ideas?category=home', { token: A })).json.ideas.length, 1);
    const p = await api('PATCH', `/api/ideas/${idea.id}`, { token: A, body: { isPinned: true, checklist: [{ id: 'a', text: 'done', done: true }] } });
    assert.equal(p.json.idea.is_pinned, true);
    assert.equal((await api('GET', '/api/ideas', { token: A })).json.ideas[0].id, idea.id, 'pinned first');
    await api('PATCH', `/api/ideas/${idea.id}`, { token: A, body: { isArchived: true } });
    assert.equal((await api('GET', '/api/ideas', { token: A })).json.ideas.length, 1);
    assert.equal((await api('GET', '/api/ideas?archived=1', { token: A })).json.ideas.length, 1);
    assert.equal((await api('GET', `/api/ideas/${idea.id}`, { token: B })).status, 404);
    assert.equal((await api('PATCH', `/api/ideas/${idea.id}`, { token: B, body: { title: 'hack' } })).status, 404);
    const d = await api('POST', `/api/ideas/${idea.id}/convert`, { token: A, body: { kind: 'doc' } });
    assert.equal(d.status, 201); assert.equal(d.json.project.kind, 'doc');
    assert.match(d.json.project.content_json.html, /<h1>خطة الرحلة<\/h1>/);
    assert.match(d.json.project.content_json.html, new RegExp(`data-file-id="${imageId}"`));
    const s = await api('POST', `/api/ideas/${idea.id}/convert`, { token: A, body: { kind: 'slides' } });
    assert.equal(s.status, 201);
    const slides = s.json.project.content_json.slides;
    assert.ok(slides.length >= 3);
    const vid = slides.flatMap((x: any) => x.elements).find((e: any) => e.type === 'video');
    assert.equal(vid.fileId, videoId); assert.equal(vid.repeatMode, 'once');
    assert.equal((await api('DELETE', `/api/ideas/${idea.id}`, { token: B })).status, 404);
    assert.equal((await api('DELETE', `/api/ideas/${idea.id}`, { token: A })).status, 200);
  });

  let docId = ''; let deckId = '';
  test('studio projects CRUD + lock', async () => {
    assert.equal((await api('POST', '/api/studio/projects', { token: A, body: { kind: 'sheet' } })).status, 400);
    const d = await api('POST', '/api/studio/projects', { token: A, body: { kind: 'doc', title: 'تقرير', content_json: { version: 1, dir: 'rtl', html: '<h1>تقرير</h1>' } } });
    assert.equal(d.status, 201); docId = d.json.project.id;
    const html = `<h1>تقرير الربع</h1><p>Hello <b>world</b></p><p><img src="/api/files/${imageId}/content" data-file-id="${imageId}"></p><p><video data-file-id="${videoId}" src="/api/files/${videoId}/content"></video></p><table><tr><td>a</td><td>b</td></tr></table>`;
    const u = await api('PATCH', `/api/studio/projects/${docId}`, { token: A, body: { content_json: { version: 1, dir: 'rtl', html }, title: 'Quarterly' } });
    assert.equal(u.status, 200); assert.equal(u.json.project.title, 'Quarterly');
    assert.equal((await api('GET', `/api/studio/projects/${docId}`, { token: B })).status, 404);
    assert.equal((await api('PATCH', `/api/studio/projects/${docId}`, { token: A, body: { is_locked: true } })).status, 200);
    assert.equal((await api('PATCH', `/api/studio/projects/${docId}`, { token: A, body: { title: 'nope' } })).status, 423);
    assert.equal((await api('DELETE', `/api/studio/projects/${docId}`, { token: A })).status, 423);
    assert.equal((await api('PATCH', `/api/studio/projects/${docId}`, { token: A, body: { is_locked: false } })).status, 200);
    const stale = await api('PATCH', `/api/studio/projects/${docId}`, { token: A, body: { title: 'old tab', baseUpdatedAt: '2000-01-01T00:00:00Z' } });
    assert.equal(stale.status, 409);
    const deck = {
      version: 1, dir: 'rtl', slides: [
        { id: 's1', background: { type: 'gradient', from: '#0f172a', to: '#6366f1', angle: 135 }, transition: 'none', duration: 1, elements: [
          { id: 't', type: 'text', x: 100, y: 100, w: 1000, h: 120, text: 'مرحبا', fontSize: 60, color: '#ffffff' },
          { id: 'r', type: 'shape', shape: 'ellipse', x: 900, y: 400, w: 200, h: 200, fill: '#22c55e' },
          { id: 'i', type: 'image', x: 100, y: 300, w: 300, h: 200, fileId: imageId, fit: 'contain' },
          { id: 'v', type: 'video', x: 600, y: 300, w: 320, h: 180, fileId: videoId, repeatMode: 'count', repeatCount: 2, playbackTrigger: 'on_click', muted: false, startTimeSec: 0, endTimeSec: 1 },
        ] },
        { id: 's2', background: { type: 'color', color: '#111827' }, transition: 'fade', duration: 2, elements: [
          { id: 'v2', type: 'video', x: 0, y: 0, w: 640, h: 360, fileId: video2Id, repeatMode: 'infinite', muted: true },
          { id: 'a', type: 'audio', x: 0, y: 0, w: 10, h: 10, fileId: audioId, repeatMode: 'once' },
        ] },
      ],
    };
    const s = await api('POST', '/api/studio/projects', { token: A, body: { kind: 'slides', title: 'Deck', content_json: deck } });
    assert.equal(s.status, 201); deckId = s.json.project.id;
    const list = await api('GET', '/api/studio/projects?kind=slides', { token: A });
    assert.ok(list.json.projects.some((p: any) => p.id === deckId && p.slide_count === 2));
    const dup = await api('POST', `/api/studio/projects/${deckId}/duplicate`, { token: A });
    assert.equal(dup.status, 201); assert.match(dup.json.project.title, /copy/);
    assert.equal((await api('DELETE', `/api/studio/projects/${dup.json.project.id}`, { token: A })).status, 200);
  });

  test('DOCX / HTML / PPTX exports (download + save to My Files)', async () => {
    const docx = await api('POST', `/api/studio/projects/${docId}/export/docx`, { token: A, raw: true });
    assert.equal(docx.status, 200);
    const z = await unzipList(docx.buf);
    assert.ok(z.list.some((n) => n.startsWith('word/media/')), 'image embedded');
    assert.match(z.read('word/document.xml'), /تقرير الربع/);
    assert.match(z.read('word/document.xml'), /clip\.mp4/, 'video referenced by name');
    const html = await api('POST', `/api/studio/projects/${docId}/export/html`, { token: A, raw: true });
    assert.equal(html.status, 200);
    const h = html.buf.toString();
    assert.match(h, /<html lang="ar" dir="rtl">/); assert.match(h, /src="data:image\/webp;base64,/); assert.match(h, /src="data:video\/mp4;base64,/);
    const pptx = await api('POST', `/api/studio/projects/${deckId}/export/pptx`, { token: A, raw: true });
    assert.equal(pptx.status, 200);
    const pz = await unzipList(pptx.buf);
    assert.ok(pz.list.includes('ppt/slides/slide1.xml') && pz.list.includes('ppt/slides/slide2.xml'));
    assert.ok(pz.list.some((n) => /ppt\/media\/.*\.mp4$/.test(n)), 'video embedded');
    assert.match(pz.read('ppt/slides/slide1.xml'), /مرحبا/);
    const saved = await api('POST', `/api/studio/projects/${docId}/export/docx?save=1`, { token: A });
    assert.equal(saved.status, 201); assert.equal(saved.json.file.name, 'Quarterly.docx');
    assert.equal((await api('POST', `/api/studio/projects/${docId}/export/pptx`, { token: A })).status, 400);
    assert.equal((await api('POST', `/api/studio/projects/${docId}/export/docx`, { token: B })).status, 404);
  });

  test('rasterised pages → PDF / ZIP / PNG', async () => {
    const sharp = (await import('sharp')).default;
    const page = await sharp({ create: { width: 794, height: 1123, channels: 3, background: '#ffffff' } }).png().toBuffer();
    const form = () => { const f = new FormData(); f.append('images', new Blob([page]), 'p1.png'); f.append('images', new Blob([page]), 'p2.png'); f.append('name', 'Report'); return f; };
    const pf = form(); pf.append('format', 'pdf');
    const pdf = await api('POST', '/api/studio/export/images', { token: A, form: pf, raw: true });
    assert.equal(pdf.status, 200); assert.equal(pdf.buf.subarray(0, 4).toString(), '%PDF');
    const { PDFDocument } = await import('pdf-lib');
    assert.equal((await PDFDocument.load(pdf.buf)).getPageCount(), 2);
    const zf = form(); zf.append('format', 'zip'); zf.append('imageFormat', 'jpg');
    const zip = await api('POST', '/api/studio/export/images', { token: A, form: zf, raw: true });
    assert.deepEqual((await unzipList(zip.buf)).list, ['Report-01.jpg', 'Report-02.jpg']);
    const sf = form(); sf.append('format', 'png'); sf.append('save', 'true');
    const png = await api('POST', '/api/studio/export/images', { token: A, form: sf });
    assert.equal(png.status, 201); assert.equal(png.json.file.category, 'image');
    const bad = new FormData(); bad.append('images', new Blob([Buffer.from('not an image')]), 'x.png'); bad.append('format', 'pdf');
    assert.equal((await api('POST', '/api/studio/export/images', { token: A, form: bad })).status, 400);
  });

  test('download video at a custom size / fps / CRF', async () => {
    const r = await api('POST', `/api/files/${videoId}/custom-export`, { token: A, body: { width: 322, height: 180, keepAspect: false, fps: 12, crf: 30, format: 'mp4' } });
    assert.equal(r.status, 202, JSON.stringify(r.json));
    const j = await waitJob(A, r.json.job.id);
    assert.equal(j.status, 'completed', j.error_message);
    const out = await api('GET', `/api/jobs/${j.id}/output`, { token: A, raw: true });
    const file = path.join(tmp, 'custom.mp4'); await fs.writeFile(file, out.buf);
    const { probe } = await import('../src/lib/media.js');
    const p = await probe(file);
    assert.deepEqual([p.width, p.height, Math.round(p.fps!)], [322, 180, 12]);
    // upscaling is allowed for custom sizes, webm too
    const w = await api('POST', `/api/files/${videoId}/custom-export`, { token: A, body: { height: 480, format: 'webm', bitrateKbps: 600 } });
    const wj = await waitJob(A, w.json.job.id);
    assert.equal(wj.status, 'completed', wj.error_message); assert.equal(wj.output_mime, 'video/webm');
    assert.equal((await api('POST', `/api/files/${imageId}/custom-export`, { token: A, body: {} })).status, 400);
    const s = await api('POST', `/api/jobs/${j.id}/save`, { token: A });
    assert.equal(s.status, 201); assert.equal(s.json.file.category, 'video');
    assert.equal((await api('POST', `/api/jobs/${j.id}/save`, { token: A })).json.already, true);
  });

  test('video editor: trim + speed + filters + text + music + merge + repeat', async () => {
    const r = await api('POST', '/api/studio/video/render', { token: A, body: {
      fileId: videoId, trimStart: 0.5, trimEnd: 1.5, speed: 2, rotate: 90, flipH: true, volume: 0.8, fadeIn: 0.2, fadeOut: 0.2,
      brightness: 0.1, contrast: 1.2, saturation: 1.3, grayscale: false, sepia: true,
      texts: [{ text: 'مرحبا MYSPACE', x: 'center', y: 'bottom', color: '#ffcc00', size: 60, start: 0, end: null, box: true }],
      musicFileId: audioId, musicVolume: 0.5, appendFileIds: [video2Id], watermarkFileId: imageId, repeatCount: 2, format: 'mp4', name: 'My edit',
    } });
    assert.equal(r.status, 202, JSON.stringify(r.json));
    const j = await waitJob(A, r.json.job.id);
    assert.equal(j.status, 'completed', j.error_message);
    assert.ok(j.saved_file_id, 'saved to My Files');
    assert.equal(j.output_name, 'My edit.mp4');
    const out = await api('GET', `/api/jobs/${j.id}/output`, { token: A, raw: true });
    const file = path.join(tmp, 'edit.mp4'); await fs.writeFile(file, out.buf);
    const { probe } = await import('../src/lib/media.js');
    const p = await probe(file);
    // (1s trimmed + 1s merged clip) × 2 repeats ÷ 2× speed = 2s; rotated 90° → portrait
    assert.ok(Math.abs(p.duration! - 2) < 0.3, `duration ${p.duration}`);
    assert.equal(p.width, 360); assert.equal(p.height, 640);
    assert.ok(p.hasAudio);
    assert.equal((await api('POST', '/api/studio/video/render', { token: A, body: { fileId: audioId } })).status, 400);
    assert.equal((await api('POST', '/api/studio/video/render', { token: B, body: { fileId: videoId } })).status, 404);
  });

  test('slides → MP4 respects repeat count, infinite loop and transitions', async () => {
    const sharp = (await import('sharp')).default;
    const png = await sharp({ create: { width: 1280, height: 720, channels: 3, background: '#1e293b' } }).png().toBuffer();
    const deck = (await api('GET', `/api/studio/projects/${deckId}`, { token: A })).json.project.content_json;
    const form = new FormData();
    for (let i = 0; i < deck.slides.length; i++) form.append('slides', new Blob([png]), `s${i}.png`);
    form.append('manifest', JSON.stringify({ height: 720, saveToFiles: true, slides: deck.slides.map((s: any) => ({ duration: s.duration, transition: s.transition, media: s.elements.filter((e: any) => e.type === 'video' || e.type === 'audio') })) }));
    const r = await api('POST', `/api/studio/projects/${deckId}/render-video`, { token: A, form });
    assert.equal(r.status, 202, JSON.stringify(r.json));
    const j = await waitJob(A, r.json.job.id, 180000);
    assert.equal(j.status, 'completed', j.error_message);
    assert.ok(j.saved_file_id);
    const out = await api('GET', `/api/jobs/${j.id}/output`, { token: A, raw: true });
    const file = path.join(tmp, 'deck.mp4'); await fs.writeFile(file, out.buf);
    const { probe } = await import('../src/lib/media.js');
    const p = await probe(file);
    // slide 1: 1s clip × 2 plays = 2s (stretches the 1s slide); slide 2: audio once (3s) → 3s, infinite video fills it; fade 0.6s overlap
    const expected = 2 + 3 - 0.6;
    assert.ok(Math.abs(p.duration! - expected) < 0.35, `duration ${p.duration} vs ${expected}`);
    assert.deepEqual([p.width, p.height], [1280, 720]);
    assert.ok(p.hasAudio);
    const bad = new FormData(); bad.append('slides', new Blob([png]), 's.png'); bad.append('manifest', JSON.stringify({ slides: [] }));
    assert.equal((await api('POST', `/api/studio/projects/${deckId}/render-video`, { token: A, form: bad })).status, 400);
  });

  test('deleting the account removes ideas and projects', async () => {
    const { getPool } = await import('../src/db/pool.js');
    const before = (await getPool().query('select count(*)::int n from studio_projects')).rows[0].n;
    assert.ok(before > 0);
    assert.equal((await api('DELETE', '/api/me', { token: A, body: { password: 'amypass123' } })).status, 200);
    assert.equal((await getPool().query('select count(*)::int n from studio_projects')).rows[0].n, 0);
    assert.equal((await getPool().query('select count(*)::int n from ideas')).rows[0].n, 0);
  });
});
