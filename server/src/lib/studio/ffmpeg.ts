import fsp from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FFMPEG, run, progressParser, probe, type ProbeResult } from '../media.js';
import { playsOf, SLIDE_W, SLIDE_H, type SlideElement } from './types.js';

// ---------- fonts ----------
const here = path.dirname(fileURLToPath(import.meta.url));
const FONT_CANDIDATES = [
  process.env.STUDIO_FONT_PATH,
  path.resolve(here, '../../../assets/fonts/Cairo.ttf'),
  path.resolve(process.cwd(), 'assets/fonts/Cairo.ttf'),
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
].filter(Boolean) as string[];
export const FONT_FILE = FONT_CANDIDATES.find((f) => fs.existsSync(f)) ?? null;
const ff = (p: string) => p.replace(/\\/g, '/').replace(/'/g, "\\'").replace(/:/g, '\\:');

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const num = (v: unknown, d: number) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const colorFF = (c: string | undefined, d = 'white') => (c && /^#[0-9a-f]{6}$/i.test(c) ? `0x${c.slice(1)}` : d);

function encodeArgs(format: 'mp4' | 'webm', o: { crf?: number; bitrateKbps?: number; audio: boolean; audioKbps?: number; preset?: string }) {
  const a: string[] = [];
  if (format === 'mp4') {
    a.push('-c:v', 'libx264', '-preset', o.preset || 'veryfast', '-pix_fmt', 'yuv420p');
    if (o.crf != null) a.push('-crf', String(clamp(Math.round(o.crf), 0, 51)));
    if (o.bitrateKbps) { const b = Math.round(o.bitrateKbps); if (o.crf == null) a.push('-b:v', `${b}k`); a.push('-maxrate', `${b}k`, '-bufsize', `${b * 2}k`); }
    if (o.crf == null && !o.bitrateKbps) a.push('-crf', '21');
    if (o.audio) a.push('-c:a', 'aac', '-b:a', `${clamp(o.audioKbps || 160, 32, 320)}k`);
    a.push('-movflags', '+faststart', '-f', 'mp4');
  } else {
    a.push('-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-pix_fmt', 'yuv420p');
    if (o.crf != null) a.push('-crf', String(clamp(Math.round(o.crf), 0, 63)), '-b:v', o.bitrateKbps ? `${Math.round(o.bitrateKbps)}k` : '0');
    else a.push('-b:v', `${Math.round(o.bitrateKbps || 2500)}k`);
    if (o.audio) a.push('-c:a', 'libopus', '-b:a', `${clamp(o.audioKbps || 128, 32, 320)}k`);
    a.push('-f', 'webm');
  }
  return a;
}

// =====================================================================
// 1) Download at any custom quality
// =====================================================================
export interface CustomVideoOptions {
  width?: number | null; height?: number | null; keepAspect?: boolean;
  bitrateKbps?: number | null; crf?: number | null; fps?: number | null;
  format: 'mp4' | 'webm'; audioKbps?: number | null;
}

export function normalizeCustomVideo(b: any): CustomVideoOptions {
  const dim = (v: unknown) => (v === undefined || v === null || v === '' ? null : clamp(Math.round(num(v, 0)), 16, 7680));
  const o: CustomVideoOptions = {
    width: dim(b?.width), height: dim(b?.height), keepAspect: b?.keepAspect !== false,
    bitrateKbps: b?.bitrateKbps ? clamp(Math.round(num(b.bitrateKbps, 0)), 50, 100000) : null,
    crf: b?.crf === undefined || b?.crf === null || b?.crf === '' ? null : clamp(Math.round(num(b.crf, 23)), 0, b?.format === 'webm' ? 63 : 51),
    fps: b?.fps ? clamp(num(b.fps, 30), 1, 120) : null,
    format: b?.format === 'webm' ? 'webm' : 'mp4',
    audioKbps: b?.audioKbps ? clamp(Math.round(num(b.audioKbps, 128)), 32, 320) : null,
  };
  return o;
}

export function customScaleFilter(o: CustomVideoOptions): string {
  const w = o.width, h = o.height;
  if (w && h) return o.keepAspect ? `scale=w=${even(w)}:h=${even(h)}:force_original_aspect_ratio=decrease:force_divisible_by=2` : `scale=${even(w)}:${even(h)},setsar=1`;
  if (w) return `scale=${even(w)}:-2`;
  if (h) return `scale=-2:${even(h)}`;
  return 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
}

export async function customVideo(input: string, output: string, o: CustomVideoOptions, duration: number | null, onProgress?: (p: number) => void, signal?: AbortSignal) {
  const p = await probe(input);
  const vf = [customScaleFilter(o)];
  if (o.fps) vf.push(`fps=${o.fps}`);
  const args = ['-hide_banner', '-y', '-nostats', '-progress', 'pipe:1', '-i', input, '-map', '0:v:0', '-map', '0:a:0?', '-vf', vf.join(','),
    ...encodeArgs(o.format, { crf: o.crf ?? undefined, bitrateKbps: o.bitrateKbps ?? undefined, audio: p.hasAudio, audioKbps: o.audioKbps ?? undefined }), output];
  await run(FFMPEG, args, { signal, onStdout: progressParser(duration ?? p.duration, onProgress) });
  onProgress?.(100);
}

// =====================================================================
// 2) Video editor
// =====================================================================
export interface TextOverlay { text: string; x: 'left' | 'center' | 'right'; y: 'top' | 'middle' | 'bottom'; color: string; size: number; start: number; end: number | null; box: boolean; opacity: number }
export interface VideoEditOptions {
  trimStart: number; trimEnd: number | null;
  speed: number; rotate: 0 | 90 | 180 | 270; flipH: boolean; flipV: boolean;
  volume: number; mute: boolean; fadeIn: number; fadeOut: number;
  brightness: number; contrast: number; saturation: number; grayscale: boolean; sepia: boolean; blur: number;
  texts: TextOverlay[];
  musicFileId: string | null; musicVolume: number; musicLoop: boolean;
  appendFileIds: string[];
  watermarkFileId: string | null; watermarkPosition: 'tl' | 'tr' | 'bl' | 'br'; watermarkOpacity: number; watermarkScale: number;
  format: 'mp4' | 'webm'; quality: number; maxHeight: number | null;
  repeatCount: number;
}

export function normalizeEdit(b: any): VideoEditOptions {
  const pos = (v: unknown, list: string[], d: string) => (list.includes(String(v)) ? String(v) : d);
  const texts: TextOverlay[] = (Array.isArray(b?.texts) ? b.texts : []).slice(0, 20).map((t: any) => ({
    text: String(t?.text ?? '').slice(0, 300), x: pos(t?.x, ['left', 'center', 'right'], 'center') as any, y: pos(t?.y, ['top', 'middle', 'bottom'], 'bottom') as any,
    color: /^#[0-9a-f]{6}$/i.test(t?.color) ? t.color : '#ffffff', size: clamp(num(t?.size, 48), 8, 300),
    start: Math.max(0, num(t?.start, 0)), end: t?.end === null || t?.end === undefined || t?.end === '' ? null : Math.max(0, num(t.end, 0)),
    box: !!t?.box, opacity: clamp(num(t?.opacity, 1), 0.05, 1),
  })).filter((t: TextOverlay) => t.text.trim());
  const rot = [0, 90, 180, 270].includes(Number(b?.rotate)) ? Number(b.rotate) : 0;
  return {
    trimStart: Math.max(0, num(b?.trimStart, 0)), trimEnd: b?.trimEnd === null || b?.trimEnd === undefined || b?.trimEnd === '' ? null : Math.max(0, num(b.trimEnd, 0)),
    speed: clamp(num(b?.speed, 1), 0.25, 4), rotate: rot as any, flipH: !!b?.flipH, flipV: !!b?.flipV,
    volume: clamp(num(b?.volume, 1), 0, 3), mute: !!b?.mute, fadeIn: clamp(num(b?.fadeIn, 0), 0, 10), fadeOut: clamp(num(b?.fadeOut, 0), 0, 10),
    brightness: clamp(num(b?.brightness, 0), -1, 1), contrast: clamp(num(b?.contrast, 1), 0, 3), saturation: clamp(num(b?.saturation, 1), 0, 3),
    grayscale: !!b?.grayscale, sepia: !!b?.sepia, blur: clamp(num(b?.blur, 0), 0, 20),
    texts,
    musicFileId: typeof b?.musicFileId === 'string' ? b.musicFileId : null, musicVolume: clamp(num(b?.musicVolume, 0.8), 0, 3), musicLoop: b?.musicLoop !== false,
    appendFileIds: Array.isArray(b?.appendFileIds) ? b.appendFileIds.filter((x: unknown) => typeof x === 'string').slice(0, 20) : [],
    watermarkFileId: typeof b?.watermarkFileId === 'string' ? b.watermarkFileId : null,
    watermarkPosition: pos(b?.watermarkPosition, ['tl', 'tr', 'bl', 'br'], 'br') as any,
    watermarkOpacity: clamp(num(b?.watermarkOpacity, 0.8), 0.05, 1), watermarkScale: clamp(num(b?.watermarkScale, 0.18), 0.03, 0.8),
    format: b?.format === 'webm' ? 'webm' : 'mp4', quality: clamp(num(b?.quality, 80), 10, 100),
    maxHeight: b?.maxHeight ? clamp(Math.round(num(b.maxHeight, 0)), 144, 4320) : null,
    repeatCount: clamp(Math.round(num(b?.repeatCount, 1)), 1, 20),
  };
}

function atempoChain(speed: number) {
  const parts: string[] = [];
  let s = speed;
  while (s > 2) { parts.push('atempo=2'); s /= 2; }
  while (s < 0.5) { parts.push('atempo=0.5'); s /= 0.5; }
  if (Math.abs(s - 1) > 1e-3) parts.push(`atempo=${s.toFixed(4)}`);
  return parts;
}

export interface EditInputs { main: string; appends: string[]; music: string | null; watermark: string | null }

/** Build the ffmpeg argument list for an edit (exported for tests). */
export async function buildEditArgs(inp: EditInputs, o: VideoEditOptions, workDir: string, output: string) {
  const mainP = await probe(inp.main);
  if (!mainP.hasVideo || !mainP.width || !mainP.height) throw new Error('The selected file has no readable video stream');
  const appendP: ProbeResult[] = [];
  for (const a of inp.appends) {
    const p = await probe(a);
    if (!p.hasVideo) throw new Error('One of the clips to merge has no video stream');
    appendP.push(p);
  }
  let W = even(mainP.width), H = even(mainP.height);
  if (o.maxHeight && Math.min(W, H) > o.maxHeight) {
    const s = o.maxHeight / Math.min(W, H); W = even(W * s); H = even(H * s);
  }
  const mainDur = mainP.duration || 0;
  const tEnd = o.trimEnd && o.trimEnd > o.trimStart ? Math.min(o.trimEnd, mainDur || o.trimEnd) : mainDur;
  const d0 = Math.max(0.1, tEnd - o.trimStart);

  const args = ['-hide_banner', '-y', '-nostats', '-progress', 'pipe:1', '-i', inp.main];
  for (const a of inp.appends) args.push('-i', a);
  let musicIdx = -1, wmIdx = -1;
  if (inp.music) { if (o.musicLoop) args.push('-stream_loop', '-1'); args.push('-i', inp.music); musicIdx = 1 + inp.appends.length; }
  if (inp.watermark) { args.push('-i', inp.watermark); wmIdx = 1 + inp.appends.length + (inp.music ? 1 : 0); }

  const f: string[] = [];
  const norm = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,format=yuv420p`;
  const anorm = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';
  const segs: { v: string; a: string; d: number }[] = [];
  f.push(`[0:v]trim=start=${o.trimStart}:end=${tEnd},setpts=PTS-STARTPTS,${norm}[v0]`);
  if (mainP.hasAudio) f.push(`[0:a]atrim=start=${o.trimStart}:end=${tEnd},asetpts=PTS-STARTPTS,${anorm}[a0]`);
  else f.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${d0}[a0]`);
  segs.push({ v: '[v0]', a: '[a0]', d: d0 });
  appendP.forEach((p, i) => {
    const k = i + 1; const d = p.duration || 0;
    f.push(`[${k}:v]setpts=PTS-STARTPTS,${norm}[v${k}]`);
    if (p.hasAudio) f.push(`[${k}:a]asetpts=PTS-STARTPTS,${anorm}[a${k}]`);
    else f.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${d}[a${k}]`);
    segs.push({ v: `[v${k}]`, a: `[a${k}]`, d });
  });
  // repeat the whole (trimmed + merged) clip N times
  const reps = Math.max(1, o.repeatCount);
  const all: string[] = [];
  if (reps > 1) {
    const vs = segs.map((s, i) => `${s.v}split=${reps}${Array.from({ length: reps }, (_, r) => `[vs${i}_${r}]`).join('')}`);
    const as = segs.map((s, i) => `${s.a}asplit=${reps}${Array.from({ length: reps }, (_, r) => `[as${i}_${r}]`).join('')}`);
    f.push(...vs, ...as);
    for (let r = 0; r < reps; r++) segs.forEach((_, i) => all.push(`[vs${i}_${r}][as${i}_${r}]`));
  } else segs.forEach((s) => all.push(`${s.v}${s.a}`));
  const n = all.length;
  f.push(`${all.join('')}concat=n=${n}:v=1:a=1[vc][ac]`);
  const totalIn = segs.reduce((s, x) => s + x.d, 0) * reps;
  const D = totalIn / o.speed;

  // ---- video chain ----
  const v: string[] = [];
  if (Math.abs(o.speed - 1) > 1e-3) v.push(`setpts=PTS/${o.speed}`);
  if (o.rotate === 90) v.push('transpose=1'); else if (o.rotate === 270) v.push('transpose=2'); else if (o.rotate === 180) v.push('hflip,vflip');
  if (o.flipH) v.push('hflip');
  if (o.flipV) v.push('vflip');
  if (o.brightness !== 0 || o.contrast !== 1 || o.saturation !== 1) v.push(`eq=brightness=${o.brightness}:contrast=${o.contrast}:saturation=${o.saturation}`);
  if (o.grayscale) v.push('hue=s=0');
  if (o.sepia) v.push('colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131');
  if (o.blur > 0) v.push(`gblur=sigma=${o.blur}`);
  const outH = o.rotate === 90 || o.rotate === 270 ? W : H;
  for (const [i, t] of o.texts.entries()) {
    if (!FONT_FILE) break;
    const tf = path.join(workDir, `text-${i}.txt`);
    await fsp.writeFile(tf, t.text);
    const x = t.x === 'left' ? '40' : t.x === 'right' ? 'w-text_w-40' : '(w-text_w)/2';
    const y = t.y === 'top' ? '40' : t.y === 'middle' ? '(h-text_h)/2' : 'h-text_h-40';
    const size = Math.max(8, Math.round((t.size * outH) / 1080));
    const end = t.end && t.end > t.start ? t.end : D + 1;
    v.push(`drawtext=fontfile='${ff(FONT_FILE)}':textfile='${ff(tf)}':fontsize=${size}:fontcolor=${colorFF(t.color)}@${t.opacity}:x=${x}:y=${y}` +
      `${t.box ? ':box=1:boxcolor=black@0.5:boxborderw=14' : ''}:enable='between(t,${t.start},${end})'`);
  }
  if (o.fadeIn > 0) v.push(`fade=t=in:st=0:d=${o.fadeIn}`);
  if (o.fadeOut > 0) v.push(`fade=t=out:st=${Math.max(0, D - o.fadeOut).toFixed(3)}:d=${o.fadeOut}`);
  f.push(`[vc]${v.length ? v.join(',') : 'null'}[vfx]`);
  let vOut = '[vfx]';
  if (wmIdx >= 0) {
    const outW = o.rotate === 90 || o.rotate === 270 ? H : W;
    const ww = even(outW * o.watermarkScale);
    const pos = { tl: 'x=24:y=24', tr: 'x=W-w-24:y=24', bl: 'x=24:y=H-h-24', br: 'x=W-w-24:y=H-h-24' }[o.watermarkPosition];
    f.push(`[${wmIdx}:v]scale=${ww}:-2,format=rgba,colorchannelmixer=aa=${o.watermarkOpacity}[wm]`);
    f.push(`[vfx][wm]overlay=${pos}:format=auto,format=yuv420p[vwm]`);
    vOut = '[vwm]';
  }

  // ---- audio chain ----
  let aOut: string | null = null;
  if (!o.mute) {
    const a = [...atempoChain(o.speed)];
    if (o.volume !== 1) a.push(`volume=${o.volume}`);
    if (o.fadeIn > 0) a.push(`afade=t=in:st=0:d=${o.fadeIn}`);
    if (o.fadeOut > 0) a.push(`afade=t=out:st=${Math.max(0, D - o.fadeOut).toFixed(3)}:d=${o.fadeOut}`);
    f.push(`[ac]${a.length ? a.join(',') : 'anull'}[aorig]`);
    aOut = '[aorig]';
  } else f.push('[ac]anullsink');
  if (musicIdx >= 0) {
    const fo = Math.min(2, D / 4);
    f.push(`[${musicIdx}:a]atrim=duration=${D.toFixed(3)},asetpts=PTS-STARTPTS,${anorm},volume=${o.musicVolume},afade=t=out:st=${Math.max(0, D - fo).toFixed(3)}:d=${fo.toFixed(3)}[mus]`);
    if (aOut) { f.push(`${aOut}[mus]amix=inputs=2:duration=first:dropout_transition=0,volume=2[amix]`); aOut = '[amix]'; }
    else { f.push(`[mus]apad=whole_dur=${D.toFixed(3)}[amus]`); aOut = '[amus]'; }
  }

  args.push('-filter_complex', f.join(';'), '-map', vOut);
  if (aOut) args.push('-map', aOut);
  const crf = o.format === 'mp4' ? Math.round(35 - (o.quality / 100) * 17) : Math.round(48 - (o.quality / 100) * 18);
  args.push(...encodeArgs(o.format, { crf, audio: !!aOut }), '-t', D.toFixed(3), output);
  return { args, duration: D, width: o.rotate === 90 || o.rotate === 270 ? H : W, height: outH };
}

export async function editVideo(inp: EditInputs, o: VideoEditOptions, workDir: string, output: string, onProgress?: (p: number) => void, signal?: AbortSignal) {
  const { args, duration } = await buildEditArgs(inp, o, workDir, output);
  await run(FFMPEG, args, { signal, onStdout: progressParser(duration, onProgress) });
  onProgress?.(100);
}

// =====================================================================
// 3) Slides → MP4
// =====================================================================
export interface SlideRenderInput {
  image: string; // rendered slide background (all static elements), PNG
  duration: number;
  transition: 'none' | 'fade' | 'slide' | 'zoom';
  media: (SlideElement & { path: string; hasAudio: boolean; hasVideo: boolean; srcDuration: number | null })[];
}

const XFADE: Record<string, string> = { fade: 'fade', slide: 'slideleft', zoom: 'zoomin' };
export const TRANSITION_SEC = 0.6;
// Closed GOPs, no B-frames: segments can be cut and joined on keyframes without re-encoding.
const X264_SEG = 'rc-lookahead=8:sync-lookahead=0:ref=2:bframes=0';

/** Effective clip length & total playing time of a media element (Infinity when looping forever). */
export function mediaTiming(el: { startTimeSec?: number; endTimeSec?: number | null; srcDuration: number | null; repeatMode?: any; repeatCount?: number; loop?: boolean; playbackTrigger?: string; delaySec?: number }) {
  const start = Math.max(0, Number(el.startTimeSec) || 0);
  const srcEnd = el.srcDuration ?? start + 5;
  const end = el.endTimeSec && el.endTimeSec > start ? Math.min(el.endTimeSec, srcEnd) : srcEnd;
  const clip = Math.max(0.1, end - start);
  const plays = playsOf(el);
  const delay = el.playbackTrigger === 'delay' ? Math.max(0, Number(el.delaySec) || 0) : 0;
  return { start, end, clip, plays, delay, total: plays === Infinity ? Infinity : clip * plays };
}

/** Compute each slide's final duration: long enough for every finite (once / N-times) clip to finish. */
export function slideDuration(s: Pick<SlideRenderInput, 'duration' | 'media'>) {
  let d = clamp(Number(s.duration) || 5, 0.5, 600);
  for (const m of s.media) {
    const t = mediaTiming(m);
    if (Number.isFinite(t.total)) d = Math.max(d, t.delay + t.total);
  }
  return Math.min(600, d);
}

export async function renderSlidesVideo(slides: SlideRenderInput[], workDir: string, output: string, opts: { height: 720 | 1080; fps?: number }, onProgress?: (p: number) => void, signal?: AbortSignal) {
  if (!slides.length) throw new Error('The presentation has no slides');
  const OH = opts.height; const OW = even((OH * 16) / 9);
  const S = OH / SLIDE_H; // slide px → output px
  const fps = opts.fps ?? 30;
  const durations = slides.map(slideDuration);
  const totalWork = durations.reduce((a, b) => a + b, 0) * 1.12;
  let done = 0;
  const report = (p: number) => onProgress?.(Math.min(99, Math.floor(p)));
  const slideTd = (i: number) => {
    const tr = slides[i]?.transition;
    return i > 0 && i < slides.length && tr && tr !== 'none' && XFADE[tr] ? Math.min(TRANSITION_SEC, durations[i - 1] / 2, durations[i] / 2) : 0;
  };

  // 1) cut every clip to its [start,end] window and size it for the slide (cached per element).
  const segFiles: string[] = [];
  for (let si = 0; si < slides.length; si++) {
    const s = slides[si]; const D = durations[si];
    const prepared: { file: string; el: SlideRenderInput['media'][number]; t: ReturnType<typeof mediaTiming>; hasA: boolean; hasV: boolean }[] = [];
    for (const [mi, el] of s.media.entries()) {
      const t = mediaTiming(el);
      const file = path.join(workDir, `clip-${si}-${mi}.mkv`);
      const a = ['-hide_banner', '-y', '-ss', String(t.start), '-t', String(t.clip), '-i', el.path];
      const hasV = el.type === 'video' && el.hasVideo;
      if (hasV) {
        const bw = even(el.w * S), bh = even(el.h * S);
        const fit = el.fit === 'cover'
          ? `scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh}`
          : `scale=${bw}:${bh}:force_original_aspect_ratio=decrease:force_divisible_by=2`;
        a.push('-map', '0:v:0', '-vf', `${fit},fps=${fps},format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18');
      } else a.push('-vn');
      const hasA = el.hasAudio && !el.muted && (el.volume ?? 1) > 0;
      if (hasA) a.push('-map', '0:a:0', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2'); else a.push('-an');
      if (!hasV && !hasA) continue;
      a.push(file);
      await run(FFMPEG, a, { signal });
      prepared.push({ file, el, t, hasA, hasV });
    }

    // 2) render the slide segment: background still + overlaid clips (looped per repeat mode) + mixed audio.
    const args = ['-hide_banner', '-y', '-nostats', '-progress', 'pipe:1', '-loop', '1', '-framerate', String(fps), '-t', D.toFixed(3), '-i', s.image];
    for (const p of prepared) {
      if (p.t.plays === Infinity) args.push('-stream_loop', '-1');
      else if (p.t.plays > 1) args.push('-stream_loop', String(p.t.plays - 1));
      args.push('-i', p.file);
    }
    const f: string[] = [`[0:v]scale=${OW}:${OH},setsar=1,fps=${fps},format=yuv420p[base0]`];
    let base = '[base0]';
    const audios: string[] = [];
    prepared.forEach((p, k) => {
      const idx = k + 1;
      const el = p.el;
      const cx = Math.round((el.x + el.w / 2) * S), cy = Math.round((el.y + el.h / 2) * S);
      if (p.hasV) {
        const chain = [`setpts=PTS-STARTPTS+${p.t.delay}/TB`];
        const op = el.opacity != null && el.opacity < 1 ? el.opacity : 1;
        const rot = Number(el.rotation) || 0;
        if (op < 1 || rot) chain.push('format=rgba');
        if (op < 1) chain.push(`colorchannelmixer=aa=${op}`);
        if (rot) chain.push(`rotate=${(rot * Math.PI) / 180}:ow=rotw(${(rot * Math.PI) / 180}):oh=roth(${(rot * Math.PI) / 180}):c=none`);
        f.push(`[${idx}:v]${chain.join(',')}[ov${k}]`);
        f.push(`${base}[ov${k}]overlay=x=${cx}-overlay_w/2:y=${cy}-overlay_h/2:eof_action=repeat:format=auto[b${k + 1}]`);
        base = `[b${k + 1}]`;
      }
      if (p.hasA) {
        const ms = Math.round(p.t.delay * 1000);
        f.push(`[${idx}:a]asetpts=PTS-STARTPTS,adelay=${ms}|${ms},volume=${clamp(el.volume ?? 1, 0, 2)}[au${k}]`);
        audios.push(`[au${k}]`);
      }
    });
    f.push(`${base}format=yuv420p,trim=duration=${D.toFixed(3)}[vout]`);
    if (audios.length) f.push(`${audios.join('')}amix=inputs=${audios.length}:duration=longest:dropout_transition=0,volume=${audios.length},aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_dur=${D.toFixed(3)},atrim=duration=${D.toFixed(3)}[aout]`);
    else f.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${D.toFixed(3)}[aout]`);
    const seg = path.join(workDir, `seg-${si}.mp4`);
    const cuts = [slideTd(si), D - slideTd(si + 1)].filter((t) => t > 0 && t < D).map((t) => (Math.round(t * fps) / fps).toFixed(4));
    args.push('-filter_complex', f.join(';'), '-map', '[vout]', '-map', '[aout]', '-t', D.toFixed(3),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-r', String(fps), '-x264-params', X264_SEG,
      ...(cuts.length ? ['-force_key_frames', cuts.join(',')] : []),
      '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', seg);
    const before = done;
    await run(FFMPEG, args, { signal, onStdout: progressParser(D, (p) => report(((before + (p / 100) * D) / totalWork) * 100)) });
    done += D;
    report((done / totalWork) * 100);
    segFiles.push(seg);
  }

  // 3) join segments. Memory stays flat no matter how many slides there are:
  //    - a transition is rendered as its own short clip (xfade of the previous tail + this head),
  //    - the slide "bodies" are stream-copied out of the segments (keyframes were forced at the cut points),
  //    - video is joined with the concat demuxer (copy), audio is mixed in a separate audio-only pass.
  const n = segFiles.length;
  const td: number[] = new Array(n).fill(0); // transition length INTO slide i
  for (let i = 1; i < n; i++) {
    const tr = slides[i].transition;
    if (tr && tr !== 'none' && XFADE[tr]) td[i] = Math.min(TRANSITION_SEC, durations[i - 1] / 2, durations[i] / 2);
  }
  const pieces: string[] = [];
  let len = 0;
  for (let i = 0; i < n; i++) {
    const head = td[i], tail = i + 1 < n ? td[i + 1] : 0;
    if (head > 0) {
      const tf = path.join(workDir, `trans-${i}.mkv`);
      const prevStart = Math.max(0, durations[i - 1] - head);
      await run(FFMPEG, ['-hide_banner', '-y', '-nostats', '-ss', prevStart.toFixed(3), '-t', head.toFixed(3), '-i', segFiles[i - 1], '-t', head.toFixed(3), '-i', segFiles[i],
        '-filter_complex', `[0:v][1:v]xfade=transition=${XFADE[slides[i].transition]}:duration=${head.toFixed(3)}:offset=0,format=yuv420p[v]`, '-map', '[v]', '-an',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-r', String(fps), '-x264-params', X264_SEG, tf], { signal });
      pieces.push(tf); len += head;
    }
    const bodyLen = durations[i] - head - tail;
    if (bodyLen > 0.02) {
      const bf = path.join(workDir, `body-${i}.mkv`);
      await run(FFMPEG, ['-hide_banner', '-y', '-ss', head.toFixed(3), '-t', bodyLen.toFixed(3), '-i', segFiles[i], '-map', '0:v:0', '-an', '-c:v', 'copy', bf], { signal });
      pieces.push(bf); len += bodyLen;
    }
    report(88 + ((i + 1) / n) * 6);
  }
  const list = path.join(workDir, 'pieces.txt');
  await fsp.writeFile(list, pieces.map((f) => `file '${path.basename(f).replace(/'/g, '')}'`).join('\n'));
  const videoOnly = path.join(workDir, 'joined.mkv');
  await run(FFMPEG, ['-hide_banner', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-map', '0:v:0', '-an', '-c:v', 'copy', videoOnly], { signal });

  const audio = path.join(workDir, 'joined.m4a');
  const aargs = ['-hide_banner', '-y'];
  for (const sf of segFiles) aargs.push('-i', sf);
  const af: string[] = [];
  let a = '[0:a]';
  for (let i = 1; i < n; i++) {
    af.push(td[i] > 0 ? `${a}[${i}:a]acrossfade=d=${td[i].toFixed(3)}[xa${i}]` : `${a}[${i}:a]concat=n=2:v=0:a=1[xa${i}]`);
    a = `[xa${i}]`;
  }
  if (af.length) aargs.push('-filter_complex', af.join(';'), '-map', a); else aargs.push('-map', '0:a');
  aargs.push('-vn', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', audio);
  await run(FFMPEG, aargs, { signal });
  report(97);

  await run(FFMPEG, ['-hide_banner', '-y', '-i', videoOnly, '-i', audio, '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', output], { signal });
  onProgress?.(100);
  return { duration: len, width: OW, height: OH };
}
