import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import sharp from 'sharp';

export const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
export const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';

export interface ProbeResult {
  duration: number | null;
  bitrate: number | null; // bits/s
  width: number | null;
  height: number | null;
  fps: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
  videoCodec: string | null;
  audioCodec: string | null;
  rotation: number;
}

export class AbortError extends Error { constructor() { super('Canceled'); this.name = 'AbortError'; } }

/**
 * FFmpeg sizes its thread pools (and the frame buffers that go with them) from the host's CPU count,
 * which on shared hosts is far more than the container's memory can feed — a 720p render peaked at
 * ~600 MB on 8 cores. Cap decoder, encoder and filter threads so jobs fit a 512 MB instance.
 */
export const FFMPEG_THREADS = Math.max(1, Math.min(16, Math.floor(Number(process.env.FFMPEG_THREADS) || 2)));
export function withThreadLimits(args: string[], threads = FFMPEG_THREADS): string[] {
  if (args.includes('-threads') || args.length < 2) return args;
  const out = ['-filter_threads', '1', '-filter_complex_threads', '1'];
  const last = args.length - 1;
  const lean = args.includes('libx264') && !args.includes('-x264-params');
  args.forEach((a, i) => {
    if (a === '-i' || i === last) {
      out.push('-threads', String(threads));
      // x264 look-ahead and reference frames dominate encoder memory; keep them small.
      if (i === last && lean) out.push('-x264-params', 'rc-lookahead=8:sync-lookahead=0:ref=2:bframes=2');
    }
    out.push(a);
  });
  return out;
}

export function run(cmd: string, args: string[], opts: { signal?: AbortSignal; onStdout?: (s: string) => void } = {}) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    if (opts.signal?.aborted) return reject(new AbortError());
    const p = spawn(cmd, cmd === FFMPEG ? withThreadLimits(args) : args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const onAbort = () => { p.kill('SIGKILL'); };
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    p.stdout.on('data', (d) => { const s = d.toString(); if (opts.onStdout) opts.onStdout(s); else stdout += s; });
    p.stderr.on('data', (d) => { stderr += d.toString(); if (stderr.length > 20000) stderr = stderr.slice(-10000); });
    p.on('error', (e) => { opts.signal?.removeEventListener('abort', onAbort); reject(e); });
    p.on('close', (code) => {
      opts.signal?.removeEventListener('abort', onAbort);
      if (opts.signal?.aborted) return reject(new AbortError());
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${cmd} exited with code ${code}: ${stderr.trim().split('\n').slice(-3).join(' | ')}`));
    });
  });
}

const parseRate = (r?: string) => {
  if (!r) return null;
  const [a, b] = r.split('/').map(Number);
  if (!a || !b) return null;
  const v = a / b;
  return Number.isFinite(v) && v > 0 && v < 1000 ? Math.round(v * 100) / 100 : null;
};

export async function probe(file: string): Promise<ProbeResult> {
  const { stdout } = await run(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file]);
  const j = JSON.parse(stdout || '{}');
  const streams: any[] = j.streams || [];
  const v = streams.find((s) => s.codec_type === 'video' && !(s.disposition?.attached_pic));
  const a = streams.find((s) => s.codec_type === 'audio');
  let rotation = 0;
  if (v) {
    const sd = (v.side_data_list || []).find((x: any) => typeof x.rotation === 'number');
    rotation = Number(v.tags?.rotate ?? sd?.rotation ?? 0) || 0;
  }
  let width = v ? Number(v.width) || null : null;
  let height = v ? Number(v.height) || null : null;
  if (width && height && Math.abs(rotation) % 180 === 90) [width, height] = [height, width];
  const duration = Number(j.format?.duration ?? v?.duration ?? a?.duration);
  const bitrate = Number(j.format?.bit_rate);
  return {
    duration: Number.isFinite(duration) && duration > 0 ? Math.round(duration * 1000) / 1000 : null,
    bitrate: Number.isFinite(bitrate) && bitrate > 0 ? Math.round(bitrate) : null,
    width, height,
    fps: v ? parseRate(v.avg_frame_rate) ?? parseRate(v.r_frame_rate) : null,
    hasVideo: !!v, hasAudio: !!a,
    videoCodec: v?.codec_name ?? null, audioCodec: a?.codec_name ?? null,
    rotation,
  };
}

// ---------- Video qualities ----------
export const QUALITIES = [
  { label: '2160p', height: 2160, name: '4K', kbps: 14000 },
  { label: '1440p', height: 1440, name: '2K', kbps: 8000 },
  { label: '1080p', height: 1080, name: 'Full HD', kbps: 4500 },
  { label: '720p', height: 720, name: 'HD', kbps: 2500 },
  { label: '480p', height: 480, name: 'SD', kbps: 1200 },
  { label: '360p', height: 360, name: '', kbps: 700 },
  { label: '240p', height: 240, name: '', kbps: 400 },
  { label: '144p', height: 144, name: '', kbps: 180 },
] as const;
export type QualityLabel = (typeof QUALITIES)[number]['label'];
export const qualityByLabel = (l: string) => QUALITIES.find((q) => q.label === l);

/** The "p" number of a video is its short side (works for portrait videos too). */
export const shortSide = (w: number, h: number) => Math.min(w, h);

export function sourceQualityLabel(w: number, h: number): string {
  const s = shortSide(w, h);
  const q = QUALITIES.find((q) => s >= q.height * 0.95);
  return q && s <= q.height * 1.15 ? q.label : `${s}p`;
}

/** Only qualities strictly below the source resolution — never upscale. */
export function convertibleQualities(w: number, h: number) {
  const s = shortSide(w, h);
  return QUALITIES.filter((q) => q.height < s * 0.95);
}

/** Even output dimensions preserving aspect ratio for a target short-side. */
export function targetDimensions(w: number, h: number, targetShort: number) {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  if (w >= h) return { width: even((w * targetShort) / h), height: targetShort };
  return { width: targetShort, height: even((h * targetShort) / w) };
}

export function estimateBytes(durationSec: number, targetKbps: number, sourceBitrate?: number | null, audioKbps = 128) {
  let videoKbps = targetKbps;
  if (sourceBitrate && sourceBitrate > 0) videoKbps = Math.min(videoKbps, sourceBitrate / 1000);
  return Math.round(((videoKbps + audioKbps) * 1000 * durationSec) / 8);
}

export interface TranscodeOptions {
  input: string;
  output: string;
  format: 'mp4' | 'webm';
  /** target short side in pixels; omit to keep source resolution */
  targetShort?: number;
  srcWidth?: number | null;
  srcHeight?: number | null;
  duration?: number | null;
  /** 10-100 */
  quality?: number;
  maxKbps?: number;
  hasAudio?: boolean;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}

export function progressParser(duration: number | null | undefined, onProgress?: (p: number) => void) {
  let buf = '';
  let last = -1;
  return (s: string) => {
    if (!onProgress || !duration) return;
    buf += s;
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      const m = /^out_time_(?:us|ms)=(\d+)/.exec(line.trim());
      if (m) {
        const pct = Math.max(0, Math.min(99, Math.floor((Number(m[1]) / 1e6 / duration) * 100)));
        if (pct !== last) { last = pct; onProgress(pct); }
      }
    }
  };
}

export async function transcodeVideo(o: TranscodeOptions) {
  const q = Math.max(10, Math.min(100, o.quality ?? 75));
  const args = ['-hide_banner', '-y', '-nostats', '-progress', 'pipe:1', '-i', o.input, '-map', '0:v:0'];
  if (o.hasAudio !== false) args.push('-map', '0:a:0?');
  if (o.targetShort && o.srcWidth && o.srcHeight) {
    // preserve aspect ratio: fix the short side, let ffmpeg compute the other (-2 keeps it even)
    args.push('-vf', o.srcWidth >= o.srcHeight ? `scale=-2:${o.targetShort}` : `scale=${o.targetShort}:-2`);
  } else {
    args.push('-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2');
  }
  if (o.format === 'mp4') {
    const crf = Math.round(35 - (q / 100) * 17);
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p');
    if (o.maxKbps) args.push('-maxrate', `${o.maxKbps}k`, '-bufsize', `${o.maxKbps * 2}k`);
    args.push('-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-f', 'mp4');
  } else {
    const crf = Math.round(48 - (q / 100) * 18);
    args.push('-c:v', 'libvpx-vp9', '-crf', String(crf), '-b:v', o.maxKbps ? `${o.maxKbps}k` : '0',
      '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-pix_fmt', 'yuv420p', '-c:a', 'libopus', '-b:a', '96k', '-f', 'webm');
  }
  args.push(o.output);
  await run(FFMPEG, args, { signal: o.signal, onStdout: progressParser(o.duration, o.onProgress) });
  o.onProgress?.(100);
}

export type AudioFormat = 'mp3' | 'wav' | 'flac';

export async function convertAudio(o: { input: string; output: string; format: AudioFormat; bitrateKbps?: number; sampleRate?: number; duration?: number | null; onProgress?: (p: number) => void; signal?: AbortSignal }) {
  const args = ['-hide_banner', '-y', '-nostats', '-progress', 'pipe:1', '-i', o.input, '-vn', '-map', '0:a:0'];
  if (o.sampleRate) args.push('-ar', String(o.sampleRate));
  if (o.format === 'mp3') args.push('-c:a', 'libmp3lame', '-b:a', `${Math.max(64, Math.min(320, o.bitrateKbps ?? 192))}k`, '-f', 'mp3');
  else if (o.format === 'wav') args.push('-c:a', 'pcm_s16le', '-f', 'wav');
  else args.push('-c:a', 'flac', '-compression_level', '5', '-f', 'flac');
  args.push(o.output);
  await run(FFMPEG, args, { signal: o.signal, onStdout: progressParser(o.duration, o.onProgress) });
  o.onProgress?.(100);
}

export type ImageFormat = 'png' | 'jpg' | 'webp';

export async function convertImage(o: { input: string; output: string; format: ImageFormat; quality?: number; maxDimension?: number }) {
  const q = Math.max(10, Math.min(100, Math.round(o.quality ?? 90)));
  const meta = await sharp(o.input, { animated: false }).metadata();
  const animated = o.format === 'webp' && (meta.pages ?? 1) > 1;
  let img = sharp(o.input, { animated, limitInputPixels: 268402689 }).rotate();
  if (o.maxDimension) img = img.resize({ width: o.maxDimension, height: o.maxDimension, fit: 'inside', withoutEnlargement: true });
  if (o.format === 'jpg') img = img.flatten({ background: '#ffffff' }).jpeg({ quality: q, mozjpeg: true });
  else if (o.format === 'webp') img = img.webp({ quality: q });
  else img = q < 100 ? img.png({ compressionLevel: 9, palette: true, quality: q }) : img.png({ compressionLevel: 9 });
  const info = await img.toFile(o.output);
  return { width: info.width, height: info.height, size: info.size };
}

export async function imageInfo(file: string) {
  const m = await sharp(file, { animated: false }).metadata();
  let w = m.width ?? null, h = m.height ?? null;
  if (m.orientation && m.orientation >= 5 && w && h) [w, h] = [h, w];
  return { width: w, height: h, pages: m.pages ?? 1 };
}

export async function imageThumbnail(input: string, output: string) {
  await sharp(input, { animated: false }).rotate().resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#1a1d27' }).jpeg({ quality: 78 }).toFile(output);
}

export async function videoThumbnail(input: string, output: string, duration?: number | null) {
  const at = duration && duration > 2 ? Math.min(duration / 3, 5) : 0;
  const tmp = `${output}.frame.png`;
  try {
    await run(FFMPEG, ['-hide_banner', '-y', '-ss', at.toFixed(2), '-i', input, '-frames:v', '1', '-vf', 'scale=480:-2', tmp]);
    await imageThumbnail(tmp, output);
  } finally {
    await fsp.rm(tmp, { force: true });
  }
}

export async function audioCover(input: string, output: string) {
  const tmp = `${output}.cover.png`;
  try {
    await run(FFMPEG, ['-hide_banner', '-y', '-i', input, '-map', '0:v:0', '-frames:v', '1', tmp]);
    await imageThumbnail(tmp, output);
    return true;
  } catch {
    return false;
  } finally {
    await fsp.rm(tmp, { force: true });
  }
}

/** Generate synthetic media (used by tests). */
export async function generateTestVideo(output: string, { width = 1280, height = 720, seconds = 2, audio = true } = {}) {
  const args = ['-hide_banner', '-y', '-f', 'lavfi', '-i', `testsrc=size=${width}x${height}:rate=25:duration=${seconds}`];
  if (audio) args.push('-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`);
  args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p');
  if (audio) args.push('-c:a', 'aac', '-shortest');
  args.push(output);
  await run(FFMPEG, args);
}

export async function generateTestAudio(output: string, seconds = 2) {
  await run(FFMPEG, ['-hide_banner', '-y', '-f', 'lavfi', '-i', `sine=frequency=523:duration=${seconds}`, output]);
}
