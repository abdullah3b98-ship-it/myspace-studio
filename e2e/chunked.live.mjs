// Live check: 1080p ~14 MB video via chunked upload, byte-exact download, quality list, cleanup.
import fs from 'node:fs'; import crypto from 'node:crypto'; import { execFileSync } from 'node:child_process';
const BASE = process.env.BASE || 'http://localhost:3100';
const f = '/tmp/ms-big-1080.mp4';
execFileSync('ffmpeg', ['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=1920x1080:rate=30:duration=12','-c:v','libx264','-preset','ultrafast','-b:v','9M','-pix_fmt','yuv420p',f]);
const data = fs.readFileSync(f); const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const s = Date.now().toString(36), email = `big-${s}@example.com`, password = `Pw-${s}-ok`;
const j = async (p, o = {}) => { const r = await fetch(BASE + p, { ...o, headers: { ...(o.headers||{}), ...(tok ? { authorization: `Bearer ${tok}` } : {}) } }); const t = await r.text(); if (!r.ok) throw new Error(`${p} ${r.status} ${t}`); return t ? JSON.parse(t) : {}; };
let tok = '';
const su = await j('/api/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, username: `big_${s}`, displayName: 'Big' }) });
tok = su.token; if (!tok) throw new Error('no token in signup response');
const init = await j('/api/uploads/init', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'big-1080p.mp4', size: data.length, mimeType: 'video/mp4' }) });
console.log(`size ${(data.length/1048576).toFixed(1)} MB → ${init.totalChunks} chunks of ${init.chunkSize/1048576} MB`);
for (let i = 0; i < init.totalChunks; i++) { const fd = new FormData(); fd.set('uploadId', init.uploadId); fd.set('index', String(i)); fd.set('chunk', new Blob([data.subarray(i*init.chunkSize, (i+1)*init.chunkSize)]), 'c'); await j('/api/uploads/chunk', { method: 'POST', body: fd }); }
const { file } = await j('/api/uploads/complete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ uploadId: init.uploadId }) });
const r = await fetch(`${BASE}/api/files/${file.id}/content?download=1`, { headers: { authorization: `Bearer ${tok}` } });
const back = Buffer.from(await r.arrayBuffer());
console.log('round-trip sha256 match:', sha(back) === sha(data), back.length, 'bytes');
const q = await j(`/api/files/${file.id}/qualities`);
console.log('qualities response:', JSON.stringify(q).slice(0, 400));
const range = await fetch(`${BASE}/api/files/${file.id}/content`, { headers: { authorization: `Bearer ${tok}`, range: 'bytes=100-199' } });
console.log('range status', range.status, (await range.arrayBuffer()).byteLength);
await j('/api/me', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) });
console.log('account deleted');
if (sha(back) !== sha(data)) process.exit(1);
