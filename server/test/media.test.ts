import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {
  probe, transcodeVideo, convertAudio, convertImage, generateTestVideo, generateTestAudio, videoThumbnail, imageThumbnail,
  convertibleQualities, sourceQualityLabel, targetDimensions, estimateBytes, AbortError,
} from '../src/lib/media.js';

let dir: string; let video: string; let portrait: string; let audio: string; let image: string;

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ms-media-'));
  video = path.join(dir, 'src.mp4'); portrait = path.join(dir, 'portrait.mp4'); audio = path.join(dir, 'a.wav'); image = path.join(dir, 'img.png');
  await generateTestVideo(video, { width: 1280, height: 720, seconds: 2 });
  await generateTestVideo(portrait, { width: 720, height: 1280, seconds: 1, audio: false });
  await generateTestAudio(audio, 2);
  await sharp({ create: { width: 640, height: 400, channels: 4, background: { r: 59, g: 130, b: 246, alpha: 1 } } }).png().toFile(image);
});
after(async () => { await fs.rm(dir, { recursive: true, force: true }); });

test('ffprobe extracts video metadata', async () => {
  const p = await probe(video);
  assert.equal(p.width, 1280); assert.equal(p.height, 720);
  assert.ok(p.duration && Math.abs(p.duration - 2) < 0.2, `duration ${p.duration}`);
  assert.equal(p.fps, 25); assert.ok(p.hasVideo); assert.ok(p.hasAudio); assert.ok(p.bitrate && p.bitrate > 0);
});

test('quality list never exceeds the source resolution', () => {
  assert.deepEqual(convertibleQualities(1280, 720).map((q) => q.label), ['480p', '360p', '240p', '144p']);
  assert.deepEqual(convertibleQualities(3840, 2160).map((q) => q.label), ['1440p', '1080p', '720p', '480p', '360p', '240p', '144p']);
  assert.deepEqual(convertibleQualities(720, 1280).map((q) => q.label), ['480p', '360p', '240p', '144p']); // portrait uses short side
  assert.equal(sourceQualityLabel(1920, 1080), '1080p');
  assert.equal(sourceQualityLabel(3840, 2160), '2160p');
  assert.equal(sourceQualityLabel(1080, 1920), '1080p');
  assert.deepEqual(targetDimensions(1280, 720, 360), { width: 640, height: 360 });
  assert.deepEqual(targetDimensions(720, 1280, 360), { width: 360, height: 640 });
  assert.ok(estimateBytes(60, 700) > 5_000_000 && estimateBytes(60, 700) < 7_000_000);
});

for (const [label, h, w] of [['360p', 360, 640], ['240p', 240, 426]] as const) {
  test(`converts 720p video to ${label} with aspect ratio preserved and original untouched`, async () => {
    const before = await fs.stat(video);
    const out = path.join(dir, `out-${label}.mp4`);
    const seen: number[] = [];
    await transcodeVideo({ input: video, output: out, format: 'mp4', targetShort: h, srcWidth: 1280, srcHeight: 720, duration: 2, maxKbps: 700, onProgress: (p) => seen.push(p) });
    const p = await probe(out);
    assert.equal(p.height, h);
    assert.equal(p.width, w);
    assert.ok(Math.abs(p.width! / p.height! - 16 / 9) < 0.02, 'aspect ratio preserved');
    assert.equal(p.videoCodec, 'h264');
    assert.equal(seen.at(-1), 100);
    const afterSt = await fs.stat(video);
    assert.equal(afterSt.size, before.size);
  });
}

test('portrait video conversion keeps orientation', async () => {
  const out = path.join(dir, 'portrait-240.mp4');
  await transcodeVideo({ input: portrait, output: out, format: 'mp4', targetShort: 240, srcWidth: 720, srcHeight: 1280, duration: 1, hasAudio: false });
  const p = await probe(out);
  assert.equal(p.width, 240); assert.equal(p.height, 426);
});

test('exports video to WEBM (VP9/Opus)', async () => {
  const out = path.join(dir, 'out.webm');
  await transcodeVideo({ input: video, output: out, format: 'webm', targetShort: 144, srcWidth: 1280, srcHeight: 720, duration: 2, quality: 60 });
  const p = await probe(out);
  assert.equal(p.videoCodec, 'vp9'); assert.equal(p.audioCodec, 'opus'); assert.equal(p.height, 144);
});

test('transcode can be canceled', async () => {
  const ac = new AbortController();
  const out = path.join(dir, 'cancel.mp4');
  const pr = transcodeVideo({ input: video, output: out, format: 'webm', srcWidth: 1280, srcHeight: 720, duration: 2, signal: ac.signal });
  setTimeout(() => ac.abort(), 50);
  await assert.rejects(pr, (e) => e instanceof AbortError);
});

for (const fmt of ['png', 'jpg', 'webp'] as const) {
  test(`exports image to ${fmt.toUpperCase()}`, async () => {
    const out = path.join(dir, `out.${fmt}`);
    const r = await convertImage({ input: image, output: out, format: fmt, quality: 80 });
    const m = await sharp(out).metadata();
    assert.equal(m.format, fmt === 'jpg' ? 'jpeg' : fmt);
    assert.equal(m.width, 640); assert.equal(m.height, 400);
    assert.ok(r.size > 0);
  });
}

for (const [fmt, codec] of [['mp3', 'mp3'], ['wav', 'pcm_s16le'], ['flac', 'flac']] as const) {
  test(`exports audio to ${fmt.toUpperCase()}`, async () => {
    const out = path.join(dir, `out.${fmt}`);
    await convertAudio({ input: audio, output: out, format: fmt, bitrateKbps: 192, duration: 2 });
    const p = await probe(out);
    assert.equal(p.audioCodec, codec);
    assert.ok(p.duration && Math.abs(p.duration - 2) < 0.2);
  });
}

test('generates thumbnails for video and image', async () => {
  const vt = path.join(dir, 'vt.jpg'); const it = path.join(dir, 'it.jpg');
  await videoThumbnail(video, vt, 2); await imageThumbnail(image, it);
  const a = await sharp(vt).metadata(); const b = await sharp(it).metadata();
  assert.equal(a.format, 'jpeg'); assert.equal(a.width, 480);
  assert.equal(b.format, 'jpeg'); assert.ok(b.width! <= 480);
});
