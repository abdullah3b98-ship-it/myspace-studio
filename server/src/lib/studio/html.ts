import fsp from 'node:fs/promises';
import sharp from 'sharp';
import { parse, type HTMLElement } from 'node-html-parser';
import type { MediaLoader } from './docx.js';
import type { DocContent } from './types.js';
import { escapeHtml } from './convert.js';

const MAX_INLINE_MEDIA = 25 * 1024 * 1024;

/** A single self-contained .html file: images (and small audio/video) are embedded as data: URLs. */
export async function buildHtml(content: DocContent, title: string, loadMedia: MediaLoader): Promise<{ html: string; skippedMedia: string[] }> {
  const root = parse(`<div id="doc">${content.html || ''}</div>`, { lowerCaseTagName: true, comment: false });
  const skippedMedia: string[] = [];
  for (const el of root.querySelectorAll('[data-file-id]') as HTMLElement[]) {
    const m = await loadMedia(el.getAttribute('data-file-id')!).catch(() => null);
    if (!m) { el.removeAttribute('src'); continue; }
    const tag = el.tagName.toLowerCase();
    try {
      if (tag === 'img') {
        const animated = m.mime === 'image/gif';
        const st = await fsp.stat(m.path);
        if (animated && st.size <= MAX_INLINE_MEDIA) el.setAttribute('src', `data:image/gif;base64,${(await fsp.readFile(m.path)).toString('base64')}`);
        else {
          const buf = await sharp(await fsp.readFile(m.path), { animated: false }).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
          el.setAttribute('src', `data:image/webp;base64,${buf.toString('base64')}`);
        }
      } else {
        const st = await fsp.stat(m.path);
        if (st.size > MAX_INLINE_MEDIA) { skippedMedia.push(m.name); el.replaceWith(`<p class="media-note">${tag === 'video' ? '🎬' : '🎵'} ${escapeHtml(m.name)}</p>`); continue; }
        el.setAttribute('src', `data:${m.mime};base64,${(await fsp.readFile(m.path)).toString('base64')}`);
      }
    } catch { skippedMedia.push(m.name); }
    el.removeAttribute('data-file-id');
  }
  const dir = content.dir === 'ltr' ? 'ltr' : 'rtl';
  const html = `<!doctype html>
<html lang="${dir === 'rtl' ? 'ar' : 'en'}" dir="${dir}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
body{margin:0;background:#f1f5f9;font-family:Cairo,'Noto Sans Arabic',system-ui,sans-serif;color:#0f172a;line-height:1.7}
#doc{max-width:820px;margin:32px auto;background:#fff;padding:56px 64px;box-shadow:0 10px 30px rgba(15,23,42,.08);border-radius:8px}
img,video{max-width:100%;height:auto;border-radius:6px}
table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border:1px solid #cbd5e1;padding:6px 10px}th{background:#e2e8f0}
.callout{background:#eef2ff;border-inline-start:4px solid #6366f1;padding:12px 16px;border-radius:6px;margin:12px 0}
blockquote{border-inline-start:4px solid #94a3b8;margin:12px 0;padding:4px 16px;color:#475569}
.media-note{color:#6366f1;font-style:italic}
@media print{body{background:#fff}#doc{box-shadow:none;margin:0}}
</style>
</head>
<body>${root.toString()}</body>
</html>`;
  return { html, skippedMedia };
}
