/**
 * API integration tests. Auth/validation checks always run; the full flow runs when
 * TEST_DATABASE_URL points at a disposable Postgres database (it will be reset!).
 */
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

const DB = process.env.TEST_DATABASE_URL || '';
process.env.DATABASE_URL = DB;
process.env.JWT_SECRET = 'test-secret-' + Math.random();
process.env.UPLOAD_CHUNK_BYTES = String(256 * 1024);
process.env.BLOB_CHUNK_BYTES = String(100 * 1024);
process.env.CACHE_DIR = path.join(os.tmpdir(), `ms-cache-test-${process.pid}`);
process.env.STORAGE_QUOTA_BYTES = String(200 * 1024 * 1024);

let server: Server; let base = ''; let tmp = '';

before(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ms-api-'));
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

async function api(method: string, url: string, { token, body, form, raw }: { token?: string; body?: unknown; form?: FormData; raw?: boolean } = {}) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + url, { method, headers, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  if (raw) return { status: r.status, res: r, json: null as any };
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json, res: r };
}

describe('auth middleware', () => {
  const protectedRoutes: [string, string][] = [
    ['GET', '/api/me'], ['GET', '/api/library'], ['GET', '/api/dashboard'], ['POST', '/api/uploads/init'], ['POST', '/api/uploads'],
    ['GET', '/api/files/00000000-0000-0000-0000-000000000000/content'], ['POST', '/api/exports'], ['GET', '/api/jobs'],
    ['POST', '/api/downloads/zip'], ['GET', '/api/folders/00000000-0000-0000-0000-000000000000/zip'], ['DELETE', '/api/me'], ['POST', '/api/items/trash'],
  ];
  for (const [m, u] of protectedRoutes) {
    test(`${m} ${u} without token → 401`, async () => {
      const r = await api(m, u, { body: m === 'GET' ? undefined : {} });
      assert.equal(r.status, 401);
    });
  }
  test('forged / garbage tokens → 401', async () => {
    assert.equal((await api('GET', '/api/me', { token: 'abc.def.ghi' })).status, 401);
    assert.equal((await api('GET', '/api/library', { token: 'nonsense' })).status, 401);
  });
  test('health & config are public', async () => {
    assert.equal((await api('GET', '/api/health')).status, 200);
    const c = await api('GET', '/api/config');
    assert.equal(c.status, 200); assert.ok(c.json.maxUploadBytes > 0);
  });
});

describe('full flow (Postgres)', { skip: !DB && 'TEST_DATABASE_URL not set' }, () => {
  let A = ''; let B = ''; let videoId = ''; let imageId = ''; let audioId = ''; let folderId = '';

  test('signup validation', async () => {
    assert.equal((await api('POST', '/api/auth/signup', { body: { email: 'bad', password: '12345678', username: 'abc', displayName: 'x' } })).status, 400);
    assert.equal((await api('POST', '/api/auth/signup', { body: { email: 'a@b.co', password: 'short', username: 'abc', displayName: 'x' } })).status, 400);
    assert.equal((await api('POST', '/api/auth/signup', { body: { email: 'a@b.co', password: '12345678', username: 'a b', displayName: 'x' } })).status, 400);
  });

  test('signup, duplicate, login, me', async () => {
    const s = await api('POST', '/api/auth/signup', { body: { email: 'alice@example.com', password: 'alicepass1', username: 'alice', displayName: 'Alice' } });
    assert.equal(s.status, 201); A = s.json.token;
    assert.match(s.res.headers.get('set-cookie') || '', /ms_token=.*HttpOnly/i);
    assert.equal((await api('POST', '/api/auth/signup', { body: { email: 'alice@example.com', password: 'alicepass1', username: 'alice2', displayName: 'A' } })).status, 409);
    assert.equal((await api('POST', '/api/auth/login', { body: { email: 'alice@example.com', password: 'wrong-pass' } })).status, 401);
    const l = await api('POST', '/api/auth/login', { body: { email: 'alice@example.com', password: 'alicepass1' } });
    assert.equal(l.status, 200); A = l.json.token;
    const me = await api('GET', '/api/me', { token: A });
    assert.equal(me.json.user.username, 'alice'); assert.equal(me.json.user.password_hash, undefined);
    const b = await api('POST', '/api/auth/signup', { body: { email: 'bob@example.com', password: 'bobpass12', username: 'bob', displayName: 'Bob' } });
    B = b.json.token;
  });

  test('direct multi-file upload with metadata, thumbnails and duplicate detection', async () => {
    const { generateTestVideo, generateTestAudio } = await import('../src/lib/media.js');
    const sharp = (await import('sharp')).default;
    const v = path.join(tmp, 'clip.mp4'); const au = path.join(tmp, 'tone.wav'); const im = path.join(tmp, 'صورة.png');
    await generateTestVideo(v, { width: 1280, height: 720, seconds: 2 });
    await generateTestAudio(au, 2);
    await sharp({ create: { width: 300, height: 200, channels: 3, background: '#8b5cf6' } }).png().toFile(im);
    const f = await api('POST', '/api/folders', { token: A, body: { name: 'Projects' } });
    assert.equal(f.status, 201); folderId = f.json.folder.id;
    const form = new FormData();
    for (const p of [v, au, im]) form.append('files', new Blob([await fs.readFile(p)]), path.basename(p));
    form.append('folderId', folderId);
    const r = await api('POST', '/api/uploads', { token: A, form });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const byCat = Object.fromEntries(r.json.files.map((x: any) => [x.category, x]));
    assert.equal(byCat.video.width, 1280); assert.equal(byCat.video.height, 720); assert.ok(byCat.video.duration_seconds > 1.5); assert.ok(byCat.video.has_thumb);
    assert.equal(byCat.image.name, 'صورة.png'); assert.ok(byCat.image.has_thumb);
    assert.equal(byCat.audio.category, 'audio');
    videoId = byCat.video.id; imageId = byCat.image.id; audioId = byCat.audio.id;
    assert.match(byCat.video.sha256_hash, /^[0-9a-f]{64}$/);
  });

  test('chunked upload of a larger file and duplicate detection', async () => {
    const big = Buffer.alloc(700 * 1024); for (let i = 0; i < big.length; i++) big[i] = i % 251;
    const init = await api('POST', '/api/uploads/init', { token: A, body: { name: 'big.bin', size: big.length, mimeType: 'application/octet-stream' } });
    assert.equal(init.status, 201);
    const { uploadId, chunkSize, totalChunks } = init.json;
    assert.equal(totalChunks, 3);
    for (let i = totalChunks - 1; i >= 0; i--) { // out of order on purpose
      const form = new FormData();
      form.append('uploadId', uploadId); form.append('index', String(i));
      form.append('chunk', new Blob([big.subarray(i * chunkSize, (i + 1) * chunkSize)]), 'chunk');
      assert.equal((await api('POST', '/api/uploads/chunk', { token: A, form })).status, 200);
    }
    const done = await api('POST', '/api/uploads/complete', { token: A, body: { uploadId } });
    assert.equal(done.status, 201); assert.equal(done.json.file.size_bytes, big.length);
    // download back and compare bytes (served from Postgres blob storage via cache)
    const dl = await api('GET', `/api/files/${done.json.file.id}/content?download=1`, { token: A, raw: true });
    assert.equal(dl.status, 200);
    assert.ok(Buffer.from(await dl.res.arrayBuffer()).equals(big));
    // upload same bytes again → duplicates
    const form = new FormData(); form.append('files', new Blob([big]), 'big-copy.bin');
    const again = await api('POST', '/api/uploads', { token: A, form });
    assert.equal(again.json.files[0].duplicate_count, 1);
    const d = await api('GET', '/api/duplicates', { token: A });
    assert.equal(d.json.groups.length, 1); assert.equal(d.json.groups[0].files.length, 2);
  });

  test('range requests for media seeking', async () => {
    const r = await fetch(`${base}/api/files/${videoId}/content`, { headers: { Authorization: `Bearer ${A}`, Range: 'bytes=0-99' } });
    assert.equal(r.status, 206); assert.equal((await r.arrayBuffer()).byteLength, 100);
    assert.match(r.headers.get('content-range') || '', /^bytes 0-99\/\d+$/);
  });

  test('user isolation: Bob cannot see or touch Alice\'s data', async () => {
    assert.equal((await api('GET', `/api/files/${videoId}/content`, { token: B })).status, 404);
    assert.equal((await api('PATCH', `/api/files/${videoId}`, { token: B, body: { name: 'hacked' } })).status, 404);
    assert.equal((await api('POST', '/api/items/trash', { token: B, body: { fileIds: [videoId] } })).status, 200);
    assert.equal((await api('GET', `/api/files/${videoId}/qualities`, { token: B })).status, 404);
    assert.equal((await api('POST', '/api/downloads/zip', { token: B, body: { fileIds: [videoId] } })).status, 404);
    assert.equal((await api('GET', `/api/folders/${folderId}/zip`, { token: B })).status, 404);
    const lib = await api('GET', '/api/library', { token: B });
    assert.equal(lib.json.files.length, 0);
    const libA = await api('GET', '/api/library', { token: A });
    assert.ok(libA.json.files.find((f: any) => f.id === videoId && !f.is_deleted), 'Bob\'s trash call must not affect Alice');
  });

  test('route validation', async () => {
    assert.equal((await api('PATCH', '/api/files/not-a-uuid', { token: A, body: { name: 'x' } })).status, 400);
    assert.equal((await api('POST', '/api/folders', { token: A, body: { name: '../x/y' } })).status, 400);
    assert.equal((await api('POST', '/api/exports', { token: A, body: { fileIds: [] , format: 'png' } })).status, 400);
    assert.equal((await api('POST', '/api/exports', { token: A, body: { fileIds: [audioId], format: 'png' } })).status, 400);
    assert.equal((await api('POST', `/api/files/${videoId}/renditions`, { token: A, body: { quality: '1080p' } })).status, 400, 'no upscaling');
    assert.equal((await api('POST', '/api/uploads/init', { token: A, body: { name: 'huge', size: 10 * 1024 ** 3 } })).status, 413);
  });

  test('video qualities show only real options, conversion creates a new rendition', async () => {
    const q = await api('GET', `/api/files/${videoId}/qualities`, { token: A });
    assert.equal(q.status, 200);
    assert.equal(q.json.source.label, '720p');
    assert.deepEqual(q.json.convertible.map((c: any) => c.label), ['480p', '360p', '240p', '144p']);
    assert.equal(q.json.available.length, 1);
    const start = await api('POST', `/api/files/${videoId}/renditions`, { token: A, body: { quality: '360p' } });
    assert.equal(start.status, 202);
    const job = await waitJob(A, start.json.job.id);
    assert.equal(job.status, 'completed', job.error_message);
    const q2 = await api('GET', `/api/files/${videoId}/qualities`, { token: A });
    const r = q2.json.available.find((x: any) => x.label === '360p');
    assert.ok(r && r.size > 0); assert.equal(r.width, 640); assert.equal(r.height, 360);
    const dl = await api('GET', `/api/renditions/${r.id}/content?download=1`, { token: A, raw: true });
    const out = path.join(tmp, 'r360.mp4'); await fs.writeFile(out, Buffer.from(await dl.res.arrayBuffer()));
    const { probe } = await import('../src/lib/media.js');
    const p = await probe(out); assert.equal(p.height, 360); assert.equal(p.width, 640);
  });

  test('format exports: image → webp, audio → mp3, video → webm', async () => {
    const r = await api('POST', '/api/exports', { token: A, body: { fileIds: [imageId], format: 'webp', quality: 70 } });
    assert.equal(r.status, 202);
    const j = await waitJob(A, r.json.jobs[0].id);
    assert.equal(j.status, 'completed', j.error_message); assert.ok(j.output_size_bytes > 0); assert.match(j.output_name, /\.webp$/);
    const o = await api('GET', `/api/jobs/${j.id}/output`, { token: A, raw: true });
    assert.equal(o.res.headers.get('content-type'), 'image/webp');
    const a = await api('POST', '/api/exports', { token: A, body: { fileIds: [audioId], format: 'mp3', bitrate: 128 } });
    assert.equal((await waitJob(A, a.json.jobs[0].id)).status, 'completed');
    const v = await api('POST', '/api/exports', { token: A, body: { fileIds: [videoId], format: 'webm', resolution: '144p', quality: 50 } });
    assert.equal((await waitJob(A, v.json.jobs[0].id)).status, 'completed');
  });

  test('ZIP: multi-file, folder and saved zip export', async () => {
    const z = await api('POST', '/api/downloads/zip', { token: A, body: { fileIds: [imageId, audioId] }, raw: true });
    assert.equal(z.status, 200); assert.equal(z.res.headers.get('content-type'), 'application/zip');
    const zp = path.join(tmp, 'multi.zip'); await fs.writeFile(zp, Buffer.from(await z.res.arrayBuffer()));
    const names = execFileSync('python3', ['-c', 'import zipfile,sys; print("\\n".join(zipfile.ZipFile(sys.argv[1]).namelist()))', zp]).toString().trim().split('\n').sort();
    assert.deepEqual(names, ['tone.wav', 'صورة.png']);
    const fz = await api('GET', `/api/folders/${folderId}/zip`, { token: A, raw: true });
    const fp = path.join(tmp, 'folder.zip'); await fs.writeFile(fp, Buffer.from(await fz.res.arrayBuffer()));
    const fnames = execFileSync('python3', ['-c', 'import zipfile,sys; print("\\n".join(zipfile.ZipFile(sys.argv[1]).namelist()))', fp]).toString().trim().split('\n');
    assert.equal(fnames.length, 3); assert.ok(fnames.every((n) => n.startsWith('Projects/')));
    const ze = await api('POST', '/api/exports/zip', { token: A, body: { folderId } });
    const j = await waitJob(A, ze.json.job.id);
    assert.equal(j.status, 'completed'); assert.equal(j.output_name, 'Projects.zip');
  });

  test('sharing: share link, revoke, public file, album, public profile', async () => {
    const s = await api('POST', '/api/shares', { token: A, body: { fileId: imageId } });
    assert.equal(s.status, 201);
    const token = s.json.share.token;
    const pub = await api('GET', `/api/public/share/${token}`);
    assert.equal(pub.status, 200); assert.equal(pub.json.file.name, 'صورة.png'); assert.equal(pub.json.file.sha256_hash, undefined);
    const c = await api('GET', `/api/public/share/${token}/content?download=1`, { raw: true });
    assert.equal(c.status, 200);
    const lib = await api('GET', '/api/library', { token: A });
    const link = lib.json.shares.find((x: any) => x.id === s.json.share.id);
    assert.equal(link.view_count, 1); assert.equal(link.download_count, 1);
    await api('PATCH', `/api/shares/${s.json.share.id}`, { token: A, body: { isActive: false } });
    assert.equal((await api('GET', `/api/public/share/${token}`)).status, 404);
    // private file is not reachable publicly
    assert.equal((await api('GET', `/api/public/files/${imageId}/content`)).status, 404);
    await api('PATCH', `/api/files/${imageId}`, { token: A, body: { isPublic: true } });
    assert.equal((await api('GET', `/api/public/files/${imageId}/content`, { raw: true })).status, 200);
    const al = await api('POST', '/api/albums', { token: A, body: { title: 'Trip', isPublic: true, fileIds: [imageId, audioId] } });
    assert.equal(al.status, 201);
    const pa = await api('GET', `/api/public/album/${al.json.item.share_token}`);
    assert.equal(pa.status, 200); assert.equal(pa.json.files.length, 1, 'albums only accept visual media');
    const prof = await api('GET', '/api/public/profile/alice');
    assert.equal(prof.status, 200); assert.equal(prof.json.files.length, 1); assert.equal(prof.json.albums.length, 1);
    await api('PATCH', '/api/me', { token: A, body: { isPublicProfile: false } });
    assert.equal((await api('GET', '/api/public/profile/alice')).status, 404);
  });

  test('tags, notes, favorites, playlist', async () => {
    const t = await api('POST', '/api/tags', { token: A, body: { name: 'work' } });
    assert.equal((await api('POST', `/api/tags/${t.json.tag.id}/assign`, { token: A, body: { fileIds: [videoId, audioId] } })).json.assigned, 2);
    await api('PATCH', `/api/files/${videoId}`, { token: A, body: { notes: 'final cut', isFavorite: true } });
    const pl = await api('POST', '/api/playlists', { token: A, body: { title: 'Mix', fileIds: [audioId] } });
    const lib = await api('GET', '/api/library', { token: A });
    const v = lib.json.files.find((f: any) => f.id === videoId);
    assert.equal(v.notes, 'final cut'); assert.equal(v.is_favorite, true); assert.deepEqual(v.tag_ids, [t.json.tag.id]);
    assert.deepEqual(lib.json.playlists.find((p: any) => p.id === pl.json.item.id).file_ids, [audioId]);
  });

  test('trash, restore, permanent delete frees storage', async () => {
    const before = (await api('GET', '/api/me', { token: A })).json.storage.used;
    assert.equal((await api('POST', '/api/items/trash', { token: A, body: { folderIds: [folderId] } })).status, 200);
    let tr = await api('GET', '/api/trash', { token: A });
    assert.equal(tr.json.folders.length, 1); assert.equal(tr.json.files.length, 0);
    assert.equal((await api('POST', '/api/items/restore', { token: A, body: { folderIds: [folderId] } })).status, 200);
    let lib = await api('GET', '/api/library', { token: A });
    assert.ok(lib.json.files.find((f: any) => f.id === videoId));
    await api('POST', '/api/items/trash', { token: A, body: { fileIds: [videoId] } });
    assert.equal((await api('POST', '/api/trash/empty', { token: A })).json.deleted, 1);
    const afterUsed = (await api('GET', '/api/me', { token: A })).json.storage.used;
    assert.ok(afterUsed < before, `${afterUsed} < ${before}`);
    assert.equal((await api('GET', `/api/files/${videoId}/content`, { token: A })).status, 404);
  });

  test('password change invalidates old sessions; account deletion removes everything', async () => {
    const old = A;
    const c = await api('POST', '/api/me/password', { token: A, body: { currentPassword: 'alicepass1', newPassword: 'alicepass2' } });
    assert.equal(c.status, 200); A = c.json.token;
    assert.equal((await api('GET', '/api/me', { token: old })).status, 401);
    assert.equal((await api('DELETE', '/api/me', { token: A, body: { password: 'nope' } })).status, 400);
    assert.equal((await api('DELETE', '/api/me', { token: A, body: { password: 'alicepass2' } })).status, 200);
    assert.equal((await api('GET', '/api/me', { token: A })).status, 401);
    const { query } = await import('../src/db/pool.js');
    const left = await query("select (select count(*) from blobs b join users u on false)::int as x, (select count(*) from files f where not exists (select 1 from users u where u.id=f.user_id))::int as orphans");
    assert.equal(left[0].orphans, 0);
    const blobs = await query("select count(*)::int as n from file_blobs where owner_id not in (select id from users)");
    assert.equal(blobs[0].n, 0);
  });

  test('forgot/reset password flow', async () => {
    const r = await api('POST', '/api/auth/forgot', { body: { email: 'bob@example.com' } });
    assert.equal(r.status, 200); assert.equal(r.json.ok, true);
    const unknown = await api('POST', '/api/auth/forgot', { body: { email: 'nobody@example.com' } });
    assert.deepEqual(unknown.json, r.json, 'no account enumeration');
    // simulate clicking the emailed link: create a token the same way the server does
    const { query } = await import('../src/db/pool.js');
    const { randomToken, sha256Hex } = await import('../src/lib/auth.js');
    const tkn = randomToken(32);
    await query("insert into password_resets (user_id, token_hash, expires_at) select id, $1, now() + interval '1 hour' from users where email='bob@example.com'", [sha256Hex(tkn)]);
    assert.equal((await api('POST', '/api/auth/reset', { body: { token: 'wrongtoken', password: 'newbobpass' } })).status, 400);
    assert.equal((await api('POST', '/api/auth/reset', { body: { token: tkn, password: 'newbobpass' } })).status, 200);
    assert.equal((await api('POST', '/api/auth/reset', { body: { token: tkn, password: 'again12345' } })).status, 400, 'single use');
    assert.equal((await api('GET', '/api/me', { token: B })).status, 401, 'old sessions revoked');
    assert.equal((await api('POST', '/api/auth/login', { body: { email: 'bob', password: 'newbobpass' } })).status, 200);
  });
});

async function waitJob(token: string, id: string, timeoutMs = 60000) {
  const t0 = Date.now();
  for (;;) {
    const r = await api('GET', `/api/jobs/${id}`, { token });
    if (['completed', 'failed', 'canceled'].includes(r.json.job.status)) return r.json.job;
    if (Date.now() - t0 > timeoutMs) throw new Error('job timeout');
    await new Promise((res) => setTimeout(res, 300));
  }
}
