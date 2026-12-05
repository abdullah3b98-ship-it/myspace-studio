import fsp from 'node:fs/promises';
import sharp from 'sharp';
import { parse, type HTMLElement, type Node as HNode, NodeType } from 'node-html-parser';
import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, HeadingLevel, ImageRun, LevelFormat, Packer, Paragraph,
  ShadingType, Table, TableCell, TableRow, TextRun, WidthType, type ParagraphChild,
} from 'docx';
import type { DocContent } from './types.js';

export interface MediaInfo { path: string; name: string; category: string; mime: string }
export type MediaLoader = (fileId: string) => Promise<MediaInfo | null>;

interface Style { bold?: boolean; italics?: boolean; underline?: boolean; strike?: boolean; color?: string; size?: number; font?: string; highlight?: string; link?: string }

const NAMED: Record<string, string> = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', orange: 'FFA500', purple: '800080', gray: '808080', grey: '808080' };
export function hexColor(v: string | undefined | null): string | undefined {
  if (!v) return undefined;
  const s = v.trim().toLowerCase();
  let m = /^#([0-9a-f]{6})$/.exec(s); if (m) return m[1].toUpperCase();
  m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s); if (m) return (m[1] + m[1] + m[2] + m[2] + m[3] + m[3]).toUpperCase();
  m = /^rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\)$/.exec(s);
  if (m) { if (m[4] !== undefined && Number(m[4]) === 0) return undefined; return [m[1], m[2], m[3]].map((x) => Math.min(255, +x).toString(16).padStart(2, '0')).join('').toUpperCase(); }
  return NAMED[s];
}

const FONT_SIZE_TAG: Record<string, number> = { '1': 10, '2': 13, '3': 16, '4': 18, '5': 24, '6': 32, '7': 48 };
function cssMap(el: HTMLElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const decl of (el.getAttribute('style') || '').split(';')) {
    const i = decl.indexOf(':');
    if (i > 0) out[decl.slice(0, i).trim().toLowerCase()] = decl.slice(i + 1).trim();
  }
  return out;
}
const pxOf = (v?: string) => { if (!v) return undefined; const m = /^([\d.]+)(px|pt|em|rem)?$/.exec(v.trim()); if (!m) return undefined; const n = +m[1]; return m[2] === 'pt' ? n / 0.75 : m[2] === 'em' || m[2] === 'rem' ? n * 16 : n; };

function styleFor(el: HTMLElement, base: Style): Style {
  const s: Style = { ...base };
  const tag = el.tagName?.toLowerCase();
  if (tag === 'b' || tag === 'strong') s.bold = true;
  if (tag === 'i' || tag === 'em') s.italics = true;
  if (tag === 'u' || tag === 'ins') s.underline = true;
  if (tag === 's' || tag === 'strike' || tag === 'del') s.strike = true;
  if (tag === 'mark') s.highlight = 'FFFF00';
  if (tag === 'code') s.font = 'Consolas';
  if (tag === 'a' && el.getAttribute('href')) { s.link = el.getAttribute('href')!; s.color = s.color ?? '2563EB'; s.underline = true; }
  if (tag === 'font') {
    const c = hexColor(el.getAttribute('color')); if (c) s.color = c;
    const f = el.getAttribute('face'); if (f) s.font = f.split(',')[0].replace(/["']/g, '').trim();
    const z = FONT_SIZE_TAG[el.getAttribute('size') || '']; if (z) s.size = z;
  }
  const css = cssMap(el);
  if (css['font-weight'] && (css['font-weight'] === 'bold' || +css['font-weight'] >= 600)) s.bold = true;
  if (css['font-style'] === 'italic') s.italics = true;
  const deco = css['text-decoration'] || css['text-decoration-line'] || '';
  if (/underline/.test(deco)) s.underline = true;
  if (/line-through/.test(deco)) s.strike = true;
  const c = hexColor(css.color); if (c) s.color = c;
  const bg = hexColor(css['background-color'] || css.background); if (bg) s.highlight = bg;
  const fz = pxOf(css['font-size']); if (fz) s.size = fz;
  if (css['font-family']) s.font = css['font-family'].split(',')[0].replace(/["']/g, '').trim();
  return s;
}

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const decode = (s: string) => s.replace(/&nbsp;/g, '\u00a0').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));

function textRun(text: string, s: Style, rtl: boolean) {
  return new TextRun({
    text, bold: s.bold, italics: s.italics, underline: s.underline ? {} : undefined, strike: s.strike, color: s.color,
    size: s.size ? Math.round(s.size * 1.5) : undefined, font: s.font, rightToLeft: rtl || ARABIC.test(text) || undefined,
    shading: s.highlight ? { type: ShadingType.CLEAR, color: 'auto', fill: s.highlight } : undefined,
  });
}

interface Img { data: Buffer; width: number; height: number }

export async function buildDocx(content: DocContent, title: string, loadMedia: MediaLoader): Promise<Buffer> {
  const root = parse(`<div>${content.html || ''}</div>`, { lowerCaseTagName: true, comment: false, blockTextElements: { pre: true } });
  const rtl = content.dir !== 'ltr';
  const pageWidthPx = 600;

  // Pre-load all images (converted to PNG/JPEG, which every Word version can open).
  const images = new Map<string, Img>();
  const media = new Map<string, MediaInfo>();
  for (const el of root.querySelectorAll('img, video, audio')) {
    const fid = el.getAttribute('data-file-id');
    if (!fid || media.has(fid)) continue;
    const m = await loadMedia(fid).catch(() => null);
    if (!m) continue;
    media.set(fid, m);
    if (el.tagName.toLowerCase() === 'img') {
      try {
        const buf = await sharp(await fsp.readFile(m.path), { animated: false }).rotate().flatten({ background: '#ffffff' }).jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true });
        images.set(fid, { data: buf.data, width: buf.info.width, height: buf.info.height });
      } catch { /* unreadable image → caption only */ }
    }
  }

  const imageRun = (el: HTMLElement): ParagraphChild | null => {
    const img = images.get(el.getAttribute('data-file-id') || '');
    if (!img) return null;
    const cssW = pxOf(cssMap(el).width) ?? pxOf(el.getAttribute('width') || undefined);
    const w = Math.min(pageWidthPx, cssW ?? img.width);
    const h = Math.round((img.height / img.width) * w);
    return new ImageRun({ type: 'jpg', data: img.data, transformation: { width: Math.round(w), height: h } });
  };

  const inline = (node: HNode, s: Style, out: ParagraphChild[]) => {
    if (node.nodeType === NodeType.TEXT_NODE) {
      const t = decode(node.rawText).replace(/\s+/g, ' ');
      if (t) out.push(s.link ? new ExternalHyperlink({ link: s.link, children: [textRun(t, s, rtl)] }) : textRun(t, s, rtl));
      return;
    }
    if (node.nodeType !== NodeType.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === 'br') { out.push(new TextRun({ break: 1 })); return; }
    if (tag === 'img') { const r = imageRun(el); if (r) out.push(r); else out.push(textRun(`[${el.getAttribute('alt') || 'image'}]`, { ...s, italics: true }, rtl)); return; }
    if (tag === 'video' || tag === 'audio') {
      const m = media.get(el.getAttribute('data-file-id') || '');
      const label = `${tag === 'video' ? '🎬' : '🎵'} ${m?.name || el.getAttribute('data-name') || tag}`;
      out.push(textRun(label, { ...s, italics: true, color: '6366F1' }, rtl));
      return;
    }
    const ns = styleFor(el, s);
    for (const c of el.childNodes) inline(c, ns, out);
  };

  const alignOf = (el: HTMLElement) => {
    const a = (cssMap(el)['text-align'] || el.getAttribute('align') || '').toLowerCase();
    return a === 'center' ? AlignmentType.CENTER : a === 'right' ? AlignmentType.RIGHT : a === 'left' ? AlignmentType.LEFT : a === 'justify' ? AlignmentType.JUSTIFIED : undefined;
  };
  const dirOf = (el: HTMLElement) => { const d = el.getAttribute('dir'); return d === 'ltr' ? false : d === 'rtl' ? true : rtl; };

  const blocks: (Paragraph | Table)[] = [];
  const HEADINGS: Record<string, (typeof HeadingLevel)[keyof typeof HeadingLevel]> = { h1: HeadingLevel.HEADING_1, h2: HeadingLevel.HEADING_2, h3: HeadingLevel.HEADING_3, h4: HeadingLevel.HEADING_4, h5: HeadingLevel.HEADING_5, h6: HeadingLevel.HEADING_6 };
  const BLOCK = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'table', 'blockquote', 'pre', 'hr', 'figure', 'section', 'article', 'header', 'footer', 'li']);

  const para = (el: HTMLElement, extra: Record<string, unknown> = {}, s: Style = {}) => {
    const children: ParagraphChild[] = [];
    for (const c of el.childNodes) inline(c, s, children);
    return new Paragraph({ children, alignment: alignOf(el), bidirectional: dirOf(el), ...extra });
  };

  const list = (el: HTMLElement, level: number, ordered: boolean, into: (Paragraph | Table)[]) => {
    for (const li of el.childNodes) {
      if (li.nodeType !== NodeType.ELEMENT_NODE || (li as HTMLElement).tagName.toLowerCase() !== 'li') continue;
      const item = li as HTMLElement;
      const children: ParagraphChild[] = [];
      const nested: HTMLElement[] = [];
      for (const c of item.childNodes) {
        const t = c.nodeType === NodeType.ELEMENT_NODE ? (c as HTMLElement).tagName.toLowerCase() : '';
        if (t === 'ul' || t === 'ol') nested.push(c as HTMLElement); else inline(c, {}, children);
      }
      into.push(new Paragraph({
        children, bidirectional: dirOf(item), alignment: alignOf(item),
        ...(ordered ? { numbering: { reference: 'ms-numbered', level: Math.min(level, 8) } } : { bullet: { level: Math.min(level, 8) } }),
      }));
      for (const n of nested) list(n, level + 1, n.tagName.toLowerCase() === 'ol', into);
    }
  };

  const walk = (container: HTMLElement, into: (Paragraph | Table)[]) => {
    let pending: ParagraphChild[] = [];
    const flush = () => { if (pending.length) { into.push(new Paragraph({ children: pending, bidirectional: rtl })); pending = []; } };
    for (const node of container.childNodes) {
      const tag = node.nodeType === NodeType.ELEMENT_NODE ? (node as HTMLElement).tagName.toLowerCase() : '';
      if (!tag || !BLOCK.has(tag)) { inline(node, {}, pending); continue; }
      flush();
      const el = node as HTMLElement;
      if (HEADINGS[tag]) into.push(para(el, { heading: HEADINGS[tag] }));
      else if (tag === 'ul' || tag === 'ol') list(el, 0, tag === 'ol', into);
      else if (tag === 'hr') into.push(new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1', space: 1 } } }));
      else if (tag === 'pre') into.push(new Paragraph({ children: decode(el.rawText).split('\n').flatMap((l, i) => [...(i ? [new TextRun({ break: 1 })] : []), new TextRun({ text: l, font: 'Consolas' })]), shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' } }));
      else if (tag === 'blockquote') into.push(para(el, { indent: { start: 480 }, border: { left: { style: BorderStyle.SINGLE, size: 18, color: '94A3B8', space: 8 } } }, { italics: true }));
      else if (tag === 'table') into.push(table(el));
      else if ((tag === 'div' || tag === 'p') && /\bcallout\b/.test(el.getAttribute('class') || '')) {
        const fill = hexColor(cssMap(el)['background-color']) ?? 'EEF2FF';
        into.push(para(el, { shading: { type: ShadingType.CLEAR, color: 'auto', fill }, border: { left: { style: BorderStyle.SINGLE, size: 24, color: '6366F1', space: 8 }, right: { style: BorderStyle.SINGLE, size: 24, color: '6366F1', space: 8 } }, spacing: { before: 120, after: 120 } }));
      } else if (el.childNodes.some((c) => c.nodeType === NodeType.ELEMENT_NODE && BLOCK.has((c as HTMLElement).tagName.toLowerCase()))) walk(el, into);
      else into.push(para(el));
    }
    flush();
  };

  const table = (el: HTMLElement): Table => {
    const rows = el.querySelectorAll('tr');
    const cols = Math.max(1, ...rows.map((r) => r.childNodes.filter((c) => c.nodeType === NodeType.ELEMENT_NODE && /^t[dh]$/.test((c as HTMLElement).tagName.toLowerCase())).length));
    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      visuallyRightToLeft: rtl,
      rows: rows.map((r) => new TableRow({
        children: r.childNodes.filter((c) => c.nodeType === NodeType.ELEMENT_NODE && /^t[dh]$/.test((c as HTMLElement).tagName.toLowerCase())).map((c) => {
          const cell = c as HTMLElement;
          const inner: (Paragraph | Table)[] = [];
          walk(cell, inner);
          const isHead = cell.tagName.toLowerCase() === 'th';
          return new TableCell({
            width: { size: Math.floor(100 / cols), type: WidthType.PERCENTAGE },
            shading: isHead ? { type: ShadingType.CLEAR, color: 'auto', fill: 'E2E8F0' } : undefined,
            children: (inner.length ? inner : [new Paragraph('')]) as Paragraph[],
          });
        }),
      })),
    });
  };

  walk(root.firstChild as HTMLElement, blocks);
  if (!blocks.length) blocks.push(new Paragraph(''));

  const doc = new Document({
    title, creator: 'MYSPACE STUDIO',
    styles: { default: { document: { run: { font: 'Cairo', size: 24 } } } },
    numbering: {
      config: [{
        reference: 'ms-numbered',
        levels: Array.from({ length: 9 }, (_, level) => ({ level, format: LevelFormat.DECIMAL, text: `%${level + 1}.`, alignment: AlignmentType.START, style: { paragraph: { indent: { start: 720 * (level + 1), hanging: 360 } } } })),
      }],
    },
    sections: [{
      properties: { page: { size: content.pageSize === 'Letter' ? { width: 12240, height: 15840 } : { width: 11906, height: 16838 } } },
      children: blocks,
    }],
  });
  return Packer.toBuffer(doc);
}
