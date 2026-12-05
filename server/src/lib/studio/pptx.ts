import fsp from 'node:fs/promises';
import sharp from 'sharp';
import PptxGenJSImport from 'pptxgenjs';
import type { MediaLoader } from './docx.js';
import { SLIDE_W, SLIDE_H, type SlidesContent, type SlideElement, type SlideBackground } from './types.js';

// pptxgenjs ships CJS; under NodeNext the class may sit on `.default`.
const PptxGenJS: any = (PptxGenJSImport as any).default ?? PptxGenJSImport;

const IN = 13.333 / SLIDE_W; // px → inches (16:9 "wide" layout)
const hex = (c?: string, d = '000000') => (c && /^#?[0-9a-f]{6}$/i.test(c) ? c.replace('#', '').toUpperCase() : d);
const ARABIC = /[\u0600-\u06FF]/;
const MAX_MEDIA_BYTES = 150 * 1024 * 1024;
const MAX_TOTAL_MEDIA = 400 * 1024 * 1024;

export async function gradientPng(from: string, to: string, angle = 135, w = SLIDE_W, h = SLIDE_H): Promise<Buffer> {
  const rad = ((angle - 90) * Math.PI) / 180;
  const x = Math.cos(rad) * 0.5, y = Math.sin(rad) * 0.5;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="${0.5 - x}" y1="${0.5 - y}" x2="${0.5 + x}" y2="${0.5 + y}"><stop offset="0" stop-color="#${hex(from)}"/><stop offset="1" stop-color="#${hex(to)}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function fitImage(path: string, boxW: number, boxH: number, fit: 'cover' | 'contain') {
  const img = sharp(await fsp.readFile(path), { animated: false }).rotate();
  if (fit === 'cover') {
    const buf = await img.resize({ width: Math.round(boxW * 1.5), height: Math.round(boxH * 1.5), fit: 'cover' }).png().toBuffer();
    return { data: buf, dx: 0, dy: 0, w: boxW, h: boxH };
  }
  const meta = await sharp(await img.png().toBuffer()).metadata();
  const iw = meta.width || boxW, ih = meta.height || boxH;
  const s = Math.min(boxW / iw, boxH / ih);
  const w = iw * s, h = ih * s;
  const buf = await sharp(await fsp.readFile(path), { animated: false }).rotate().resize({ width: Math.max(1, Math.round(w * 1.5)), height: Math.max(1, Math.round(h * 1.5)), fit: 'fill' }).png().toBuffer();
  return { data: buf, dx: (boxW - w) / 2, dy: (boxH - h) / 2, w, h };
}

const SHAPES: Record<string, string> = { rect: 'rect', roundRect: 'roundRect', ellipse: 'ellipse', triangle: 'triangle', line: 'line', star: 'star5', arrow: 'rightArrow' };

export async function buildPptx(content: SlidesContent, title: string, loadMedia: MediaLoader, posterOf?: (fileId: string) => Promise<Buffer | null>): Promise<{ buffer: Buffer; skippedMedia: string[] }> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = title;
  pptx.company = 'MYSPACE STUDIO';
  pptx.rtlMode = content.dir === 'rtl';
  let mediaBytes = 0;
  const skippedMedia: string[] = [];

  const background = async (slide: any, bg: SlideBackground) => {
    if (bg.type === 'gradient') slide.background = { data: `image/png;base64,${(await gradientPng(bg.from || '#0f172a', bg.to || '#6366f1', bg.angle)).toString('base64')}` };
    else if (bg.type === 'image' && bg.fileId) {
      const m = await loadMedia(bg.fileId).catch(() => null);
      if (m) {
        const buf = await sharp(await fsp.readFile(m.path), { animated: false }).rotate().resize({ width: 1920, height: 1080, fit: 'cover' }).jpeg({ quality: 85 }).toBuffer();
        slide.background = { data: `image/jpeg;base64,${buf.toString('base64')}` };
      } else slide.background = { color: hex(bg.color, '0F172A') };
    } else slide.background = { color: hex(bg.color, 'FFFFFF') };
  };

  for (const s of content.slides || []) {
    const slide = pptx.addSlide();
    await background(slide, s.background || { type: 'color', color: '#ffffff' });
    for (const el of s.elements || []) await addElement(pptx, slide, el);
    if (s.notes) slide.addNotes(s.notes);
  }

  async function addElement(p: any, slide: any, el: SlideElement) {
    const box = { x: el.x * IN, y: el.y * IN, w: Math.max(1, el.w) * IN, h: Math.max(1, el.h) * IN };
    const rotate = el.rotation ? Math.round(el.rotation) : undefined;
    const transparency = el.opacity != null && el.opacity < 1 ? Math.round((1 - el.opacity) * 100) : undefined;
    if (el.type === 'text') {
      slide.addText(el.text || '', {
        ...box, rotate, fontFace: el.fontFamily || 'Cairo', fontSize: Math.max(6, Math.round((el.fontSize || 24) * 0.75)),
        color: hex(el.color, '111111'), bold: !!el.bold, italic: !!el.italic, underline: el.underline ? { style: 'sng' } : undefined,
        align: el.align || 'center', valign: 'top', margin: 4, transparency,
        rtlMode: el.dir === 'rtl' || (el.dir !== 'ltr' && ARABIC.test(el.text || '')),
        fill: el.bg ? { color: hex(el.bg) } : undefined, fit: 'shrink',
      });
      return;
    }
    if (el.type === 'shape') {
      const shape = SHAPES[el.shape || 'rect'] || 'rect';
      slide.addShape(shape, {
        ...box, rotate,
        fill: shape === 'line' ? undefined : { color: hex(el.fill, '6366F1'), transparency },
        line: { color: hex(el.stroke || el.fill, '6366F1'), width: Math.max(0, el.strokeWidth ?? (shape === 'line' ? 3 : 0)) * 0.75 },
        rectRadius: shape === 'roundRect' ? 0.15 : undefined,
      });
      return;
    }
    if (!el.fileId) return;
    const m = await loadMedia(el.fileId).catch(() => null);
    if (!m) { skippedMedia.push(el.fileName || el.fileId); return; }
    if (el.type === 'image') {
      try {
        const f = await fitImage(m.path, el.w, el.h, el.fit === 'cover' ? 'cover' : 'contain');
        slide.addImage({ data: `image/png;base64,${f.data.toString('base64')}`, x: (el.x + f.dx) * IN, y: (el.y + f.dy) * IN, w: f.w * IN, h: f.h * IN, rotate, transparency });
      } catch { skippedMedia.push(m.name); }
      return;
    }
    // video / audio: embedded as real media (PowerPoint plays them); repeat/trigger settings are kept in MYSPACE only.
    const st = await fsp.stat(m.path);
    const ext = (m.name.split('.').pop() || '').toLowerCase();
    const okType = el.type === 'video' ? ['mp4', 'm4v', 'mov'].includes(ext) || m.mime === 'video/mp4' : ['mp3', 'm4a', 'wav'].includes(ext) || /audio\/(mpeg|mp4|wav)/.test(m.mime);
    if (!okType || st.size > MAX_MEDIA_BYTES || mediaBytes + st.size > MAX_TOTAL_MEDIA) {
      skippedMedia.push(m.name);
      const poster = el.type === 'video' && posterOf ? await posterOf(el.fileId).catch(() => null) : null;
      if (poster) slide.addImage({ data: `image/jpeg;base64,${poster.toString('base64')}`, ...box, rotate });
      return;
    }
    mediaBytes += st.size;
    const data = (await fsp.readFile(m.path)).toString('base64');
    const mime = el.type === 'video' ? (ext === 'mov' ? 'video/quicktime' : 'video/mp4') : ext === 'wav' ? 'audio/wav' : ext === 'm4a' ? 'audio/mp4' : 'audio/mpeg';
    const opts: any = { type: el.type, data: `${mime};base64,${data}`, extn: ext || (el.type === 'video' ? 'mp4' : 'mp3'), ...box };
    if (el.type === 'video' && posterOf) {
      const poster = await posterOf(el.fileId).catch(() => null);
      if (poster) opts.cover = `image/jpeg;base64,${poster.toString('base64')}`;
    }
    slide.addMedia(opts);
  }

  const buffer = (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
  return { buffer, skippedMedia };
}
