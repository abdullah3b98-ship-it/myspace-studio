import crypto from 'node:crypto';
import type { DocContent, Slide, SlideElement, SlidesContent } from './types.js';

const id = () => crypto.randomUUID().slice(0, 8);
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

interface IdeaRow { title: string; content: string; checklist: { text: string; done: boolean }[]; tags: string[]; category: string; color: string }
interface FileRow { id: string; name: string; category: string; mime_type: string; width: number | null; height: number | null }

const COLOR_HEX: Record<string, string> = {
  default: '#6366f1', red: '#ef4444', orange: '#f97316', yellow: '#eab308', green: '#22c55e',
  teal: '#14b8a6', blue: '#3b82f6', purple: '#a855f7', pink: '#ec4899', gray: '#6b7280',
};

export function ideaToDoc(idea: IdeaRow, files: FileRow[], lang: 'ar' | 'en'): DocContent {
  const parts: string[] = [];
  parts.push(`<h1>${escapeHtml(idea.title || (lang === 'ar' ? 'فكرة' : 'Idea'))}</h1>`);
  if (idea.tags?.length) parts.push(`<p><em>${escapeHtml(idea.tags.map((t) => '#' + t).join('  '))}</em></p>`);
  for (const block of (idea.content || '').split(/\n{2,}/)) {
    const t = block.trim();
    if (!t) continue;
    const lines = t.split('\n');
    if (lines.every((l) => /^\s*[-*•]\s+/.test(l))) parts.push(`<ul>${lines.map((l) => `<li>${escapeHtml(l.replace(/^\s*[-*•]\s+/, ''))}</li>`).join('')}</ul>`);
    else parts.push(`<p>${lines.map(escapeHtml).join('<br>')}</p>`);
  }
  if (idea.checklist?.length) {
    parts.push(`<h2>${lang === 'ar' ? 'قائمة المهام' : 'Checklist'}</h2>`);
    parts.push(`<ul>${idea.checklist.map((c) => `<li>${c.done ? '☑' : '☐'} ${escapeHtml(c.text)}</li>`).join('')}</ul>`);
  }
  for (const f of files) {
    if (f.category === 'image' || f.category === 'gif') parts.push(`<p><img src="/api/files/${f.id}/content" data-file-id="${f.id}" alt="${escapeHtml(f.name)}" style="max-width:100%"></p>`);
    else if (f.category === 'video') parts.push(`<p><video src="/api/files/${f.id}/content" data-file-id="${f.id}" data-name="${escapeHtml(f.name)}" controls style="max-width:100%"></video></p>`);
    else if (f.category === 'audio') parts.push(`<p><audio src="/api/files/${f.id}/content" data-file-id="${f.id}" data-name="${escapeHtml(f.name)}" controls></audio></p>`);
    else parts.push(`<p>📎 ${escapeHtml(f.name)}</p>`);
  }
  return { version: 1, html: parts.join('\n'), dir: lang === 'ar' ? 'rtl' : 'ltr', pageSize: 'A4' };
}

const textEl = (o: Partial<SlideElement> & { text: string }): SlideElement => ({
  id: id(), type: 'text', x: 80, y: 60, w: 1120, h: 100, fontSize: 40, color: '#ffffff', align: 'center', dir: 'auto', fontFamily: 'Cairo', ...o,
});

export function ideaToSlides(idea: IdeaRow, files: FileRow[], lang: 'ar' | 'en'): SlidesContent {
  const accent = COLOR_HEX[idea.color] ?? COLOR_HEX.default;
  const bg = { type: 'gradient' as const, from: '#0f172a', to: accent, angle: 135 };
  const align = lang === 'ar' ? 'right' : 'left';
  const slides: Slide[] = [];
  slides.push({
    id: id(), background: bg, transition: 'fade', duration: 5,
    elements: [
      textEl({ text: idea.title || (lang === 'ar' ? 'فكرة' : 'Idea'), y: 250, h: 140, fontSize: 64, bold: true }),
      ...(idea.tags?.length ? [textEl({ text: idea.tags.map((t) => '#' + t).join('  '), y: 410, h: 60, fontSize: 26, color: '#e2e8f0' })] : []),
    ],
  });
  const lines = (idea.content || '').split('\n').map((l) => l.replace(/^\s*[-*•]\s+/, '').trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i += 6) {
    slides.push({
      id: id(), background: { type: 'color', color: '#0f172a' }, transition: 'slide', duration: 6,
      elements: [
        { id: id(), type: 'shape', shape: 'rect', x: 0, y: 0, w: 1280, h: 12, fill: accent },
        textEl({ text: idea.title || (lang === 'ar' ? 'الفكرة' : 'The idea'), y: 50, h: 80, fontSize: 40, bold: true, align }),
        textEl({ text: lines.slice(i, i + 6).map((l) => '• ' + l).join('\n'), y: 160, h: 500, fontSize: 30, align, color: '#e2e8f0' }),
      ],
    });
  }
  if (idea.checklist?.length) {
    slides.push({
      id: id(), background: { type: 'color', color: '#0f172a' }, transition: 'fade', duration: 6,
      elements: [
        textEl({ text: lang === 'ar' ? 'قائمة المهام' : 'Checklist', y: 50, h: 80, fontSize: 40, bold: true, align }),
        textEl({ text: idea.checklist.slice(0, 10).map((c) => `${c.done ? '☑' : '☐'} ${c.text}`).join('\n'), y: 160, h: 520, fontSize: 28, align, color: '#e2e8f0' }),
      ],
    });
  }
  for (const f of files) {
    if (!['image', 'gif', 'video'].includes(f.category)) continue;
    const media: SlideElement = { id: id(), type: f.category === 'video' ? 'video' : 'image', x: 140, y: 110, w: 1000, h: 560, fileId: f.id, fileName: f.name, fit: 'contain' };
    if (media.type === 'video') Object.assign(media, { playbackTrigger: 'auto', repeatMode: 'once', repeatCount: 1, muted: false, volume: 1, startTimeSec: 0, endTimeSec: null, showControls: true });
    slides.push({
      id: id(), background: { type: 'color', color: '#020617' }, transition: 'zoom', duration: 6,
      elements: [textEl({ text: f.name, y: 30, h: 60, fontSize: 26, color: '#cbd5e1' }), media],
    });
  }
  return { version: 1, dir: lang === 'ar' ? 'rtl' : 'ltr', slides };
}
