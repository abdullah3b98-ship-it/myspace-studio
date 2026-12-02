import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { writeZip, uniqueNames } from '../src/lib/zip.js';
import { hashPassword, verifyPassword, signJwt, verifyJwt } from '../src/lib/auth.js';
import { categorize, guessMime } from '../src/lib/categorize.js';

test('ZIP streaming writes every entry with unique names and nested folders', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ms-zip-'));
  const a = path.join(dir, 'a.txt'); const b = path.join(dir, 'b.bin');
  await fsp.writeFile(a, 'hello مرحبا');
  await fsp.writeFile(b, Buffer.alloc(300_000, 7));
  const out = path.join(dir, 'out.zip');
  const n = await writeZip([
    { name: 'a.txt', source: async () => a },
    { name: 'a.txt', source: async () => a },
    { name: 'Folder/Sub/b.bin', source: async () => b },
    { name: '../evil/../x.txt', source: async () => a },
  ], fs.createWriteStream(out));
  assert.ok(n > 0);
  const listing = execFileSync('python3', ['-c', 'import zipfile,sys,json; z=zipfile.ZipFile(sys.argv[1]); print(json.dumps({i.filename:i.file_size for i in z.infolist()})); assert z.testzip() is None', out]).toString();
  const files = JSON.parse(listing);
  assert.deepEqual(Object.keys(files).sort(), ['Folder/Sub/b.bin', 'a (2).txt', 'a.txt', 'evil/x.txt']);
  assert.equal(files['Folder/Sub/b.bin'], 300_000);
  await fsp.rm(dir, { recursive: true, force: true });
});

test('uniqueNames is case-insensitive', () => {
  assert.deepEqual(uniqueNames(['A.jpg', 'a.jpg', 'a.jpg']), ['A.jpg', 'a (2).jpg', 'a (3).jpg']);
});

test('password hashing uses salted scrypt and verifies in constant time', () => {
  const h1 = hashPassword('correct horse'); const h2 = hashPassword('correct horse');
  assert.notEqual(h1, h2);
  assert.ok(verifyPassword('correct horse', h1));
  assert.ok(!verifyPassword('wrong', h1));
  assert.ok(!verifyPassword('x', 'garbage'));
});

test('JWT sign/verify rejects tampering, wrong secret and expiry', () => {
  const t = signJwt('user-1', 3, 60, 'secret-a');
  assert.equal(verifyJwt(t, 'secret-a')?.sub, 'user-1');
  assert.equal(verifyJwt(t, 'secret-b'), null);
  const [h, p, s] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ sub: 'admin', tv: 3, iat: 0, exp: 9999999999 })).toString('base64url');
  assert.equal(verifyJwt(`${h}.${forged}.${s}`, 'secret-a'), null);
  assert.equal(verifyJwt(signJwt('u', 0, -10, 'secret-a'), 'secret-a'), null);
  assert.equal(verifyJwt('not-a-jwt', 'secret-a'), null);
});

test('file categorization', () => {
  assert.equal(categorize('x.gif', guessMime('x.gif')), 'gif');
  assert.equal(categorize('x.MP4', guessMime('x.MP4')), 'video');
  assert.equal(categorize('x.rar', guessMime('x.rar')), 'archive');
  assert.equal(categorize('x.psd', guessMime('x.psd')), 'project');
  assert.equal(categorize('x.docx', guessMime('x.docx')), 'document');
  assert.equal(categorize('x.pdf', guessMime('x.pdf')), 'pdf');
  assert.equal(categorize('x.flac', guessMime('x.flac')), 'audio');
  assert.equal(categorize('x.weird', guessMime('x.weird')), 'other');
});
