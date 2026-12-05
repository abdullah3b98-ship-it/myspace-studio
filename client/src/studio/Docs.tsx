import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  FileType2, Undo2, Redo2, Bold, Italic, Underline, Strikethrough, List, ListOrdered, AlignLeft, AlignCenter, AlignRight, AlignJustify, Link2, Image as ImageIcon,
  Film, Music, Table, Minus, Eraser, Quote, ArrowLeft, ArrowRight, FileOutput, Lock, Unlock, Highlighter, Baseline, Indent, Outdent, FileText, FileCode2, Images, Pilcrow,
} from 'lucide-react';
import { Button, IconButton, Select, Spinner, cx } from '../components/ui';
import { get, patch } from '../lib/api';
import { usePrefs } from '../lib/i18n';
import { useToast } from '../context/Toast';
import { useDialogs } from '../components/Dialogs';
import { ProjectList } from './ProjectList';
import { ExportDialog } from './ExportDialog';
import { DOC_TEMPLATES, docTemplate } from './templates';
import { MediaPicker, SaveState, fileSrc, imagesForm, rasterize, runExport, thumbSrc, useAutosave } from './shared';
import type { DocContent } from './types';
import type { StudioProject } from '../lib/types';

const PAGE = { A4: { w: 794, h: 1123, pt: 595 }, Letter: { w: 816, h: 1056, pt: 612 } };

/** Strip scripts, event handlers and javascript: URLs from pasted/stored HTML. */
export function sanitizeHtml(html: string) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  doc.querySelectorAll('script,style,iframe,object,embed,link,meta,form,input,button,textarea,select').forEach((n) => n.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      if (n.startsWith('on') || ((n === 'href' || n === 'src') && /^\s*(javascript|data:text)/i.test(a.value))) el.removeAttribute(a.name);
    }
  });
  return doc.body.firstElementChild!.innerHTML;
}

export function DocsPage() {
  const { t, lang } = usePrefs();
  const labels: Record<string, string> = { blank: t('docs.tpl.blank'), report: t('docs.tpl.report'), letter: t('docs.tpl.letter'), notes: t('docs.tpl.notes'), resume: t('docs.tpl.resume') };
  return (
    <ProjectList kind="doc" basePath="/studio/docs" title={t('nav.docs')} desc={t('docs.desc')} icon={<FileType2 className="size-5" />}
      templates={DOC_TEMPLATES.map((id) => ({
        id, label: labels[id], content: () => docTemplate(id, lang),
        preview: <div className="size-full bg-white p-3 overflow-hidden text-[5px] leading-tight text-slate-700 [&_h1]:text-[9px] [&_h1]:font-bold [&_h2]:text-[7px] [&_h2]:font-bold [&_h3]:font-bold" dir={lang === 'ar' ? 'rtl' : 'ltr'} dangerouslySetInnerHTML={{ __html: docTemplate(id, lang).html }} />,
      }))} />
  );
}

export function DocEditor() {
  const { id } = useParams();
  const { t, lang, dir: uiDir } = usePrefs();
  const toast = useToast();
  const dialogs = useDialogs();
  const nav = useNavigate();
  const [p, setP] = useState<StudioProject | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState<DocContent | null>(null);
  const [picker, setPicker] = useState<null | 'image' | 'video' | 'audio'>(null);
  const [exporting, setExporting] = useState(false);
  const ed = useRef<HTMLDivElement>(null);
  const savedRange = useRef<Range | null>(null);

  useEffect(() => {
    get(`/api/studio/projects/${id}`).then((r) => {
      setP(r.project); setTitle(r.project.title);
      const c = r.project.content_json as DocContent;
      setContent({ version: 1, html: sanitizeHtml(c.html || '<p><br></p>'), dir: c.dir || (lang === 'ar' ? 'rtl' : 'ltr'), pageSize: c.pageSize || 'A4' });
    }).catch((e) => { toast(e.message, 'error'); nav('/studio/docs'); });
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ed.current && content && ed.current.innerHTML !== content.html && document.activeElement !== ed.current) ed.current.innerHTML = content.html; }, [content?.html, p?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const locked = !!p?.is_locked;
  const { state, flush } = useAutosave(p?.id, { title, content_json: content }, !!p && !locked, p?.updated_at, (e) => toast(e.code === 'stale' ? t('studio.stale') : e.message, 'error'));

  const sync = () => { if (ed.current) setContent((c) => c && { ...c, html: ed.current!.innerHTML }); };
  const cmd = (c: string, v?: string) => { ed.current?.focus(); restore(); document.execCommand(c, false, v); sync(); };
  const remember = () => { const s = window.getSelection(); if (s && s.rangeCount && ed.current?.contains(s.anchorNode)) savedRange.current = s.getRangeAt(0).cloneRange(); };
  const restore = () => { const r = savedRange.current; if (!r) return; const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(r); };
  const insertHtml = (h: string) => { ed.current?.focus(); restore(); document.execCommand('insertHTML', false, h); sync(); };

  const onPaste = (e: React.ClipboardEvent) => {
    const html = e.clipboardData.getData('text/html');
    if (html) { e.preventDefault(); document.execCommand('insertHTML', false, sanitizeHtml(html)); sync(); }
  };
  const link = async () => { remember(); const url = await dialogs.prompt({ title: t('docs.link'), label: 'URL', placeholder: 'https://', type: 'url' }); if (url && /^(https?:|mailto:)/i.test(url)) cmd('createLink', url); };
  const table = async () => {
    remember();
    const v = await dialogs.prompt({ title: t('docs.table'), label: t('docs.tableSize'), value: '3x3' });
    const m = v && /^(\d+)\s*[x×*]\s*(\d+)$/i.exec(v.trim()); if (!m) return;
    const r = Math.min(30, +m[1]), c = Math.min(12, +m[2]);
    insertHtml(`<table style="width:100%;border-collapse:collapse"><tbody>${Array.from({ length: r }, (_, i) => `<tr>${Array.from({ length: c }, () => (i === 0 ? '<th style="border:1px solid #94a3b8;padding:6px">&nbsp;</th>' : '<td style="border:1px solid #94a3b8;padding:6px">&nbsp;</td>')).join('')}</tr>`).join('')}</tbody></table><p><br></p>`);
  };
  const addMedia = (fs: { id: string; name: string; category: string }[]) => {
    for (const f of fs) {
      if (f.category === 'image' || f.category === 'gif') insertHtml(`<img src="${fileSrc(f.id)}" data-file-id="${f.id}" alt="${f.name.replace(/"/g, '')}" style="max-width:100%">`);
      else if (f.category === 'video') insertHtml(`<video src="${fileSrc(f.id)}" data-file-id="${f.id}" data-name="${f.name.replace(/"/g, '')}" controls style="max-width:100%"></video><p><br></p>`);
      else insertHtml(`<audio src="${fileSrc(f.id)}" data-file-id="${f.id}" data-name="${f.name.replace(/"/g, '')}" controls></audio><p><br></p>`);
    }
  };

  /** Render the document into page images (A4/Letter) for PDF / PNG. */
  const renderPages = async (progress: (p: number, l?: string) => void) => {
    const size = PAGE[content!.pageSize || 'A4'];
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;z-index:-1;';
    const page = document.createElement('div');
    page.className = 'doc-page';
    page.dir = content!.dir || 'rtl';
    page.style.cssText = `width:${size.w}px;padding:72px;background:#fff;color:#0f172a;box-sizing:border-box;`;
    page.innerHTML = content!.html;
    page.querySelectorAll('video[data-file-id]').forEach((v) => { const img = document.createElement('img'); img.src = thumbSrc(v.getAttribute('data-file-id')!); img.style.maxWidth = '100%'; v.replaceWith(img); });
    page.querySelectorAll('audio').forEach((a) => { const s = document.createElement('p'); s.textContent = `🎵 ${a.getAttribute('data-name') || ''}`; a.replaceWith(s); });
    host.appendChild(page); document.body.appendChild(host);
    try {
      await Promise.all([...page.querySelectorAll('img')].map((im) => (im.complete ? null : new Promise((r) => { im.onload = im.onerror = r; }))));
      progress(10, t('studio.rendering'));
      const full = await rasterize(page, { pixelRatio: 2, background: '#ffffff' });
      const bmp = await createImageBitmap(full);
      const pageH = size.h * 2;
      const n = Math.max(1, Math.ceil(bmp.height / pageH));
      const out: Blob[] = [];
      for (let i = 0; i < n; i++) {
        const c = document.createElement('canvas'); c.width = bmp.width; c.height = pageH;
        const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(bmp, 0, i * pageH, bmp.width, Math.min(pageH, bmp.height - i * pageH), 0, 0, bmp.width, Math.min(pageH, bmp.height - i * pageH));
        out.push(await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png')));
        progress(10 + Math.round(((i + 1) / n) * 60));
      }
      return out;
    } finally { host.remove(); }
  };

  const runExp = async (fmt: string, save: boolean, progress: (p: number, l?: string) => void) => {
    try {
      await flush();
      let r: { file?: any; info?: any };
      if (fmt === 'docx' || fmt === 'html') { progress(30); r = await runExport(`/api/studio/projects/${p!.id}/export/${fmt}${save ? '?save=1' : ''}`, {}, `${title}.${fmt}`, save); }
      else {
        const pages = await renderPages(progress);
        progress(80, t('studio.uploading'));
        const size = PAGE[content!.pageSize || 'A4'];
        r = await runExport('/api/studio/export/images', imagesForm(pages, { format: fmt === 'pdf' ? 'pdf' : pages.length > 1 ? 'zip' : 'png', name: title, pageWidthPt: size.pt, imageFormat: 'png' }), `${title}.${fmt === 'pdf' ? 'pdf' : pages.length > 1 ? 'zip' : 'png'}`, save);
      }
      progress(100);
      toast(save ? t('studio.savedToast') : t('studio.exported'), 'success');
      if (r.info?.skippedMedia?.length) toast(t('studio.skippedMedia', { n: r.info.skippedMedia.length }), 'info');
    } catch (e: any) { toast(e.message, 'error'); throw e; }
  };

  if (!p || !content) return <div className="py-20 flex justify-center"><Spinner /></div>;
  const Back = uiDir === 'rtl' ? ArrowRight : ArrowLeft;
  const size = PAGE[content.pageSize || 'A4'];
  const B = ({ icon, label, onClick, active }: { icon: React.ReactNode; label: string; onClick: () => void; active?: boolean }) => (
    <IconButton label={label} active={active} disabled={locked} onMouseDown={(e) => e.preventDefault()} onClick={onClick} className="size-8 [&_svg]:size-4">{icon}</IconButton>
  );
  return (
    <div className="-mx-3 sm:-mx-6 -my-5 sm:-my-7">
      <div className="sticky top-16 z-20 bg-panel/95 backdrop-blur border-b border-line">
        <div className="flex items-center gap-2 px-3 sm:px-5 h-14">
          <IconButton label={t('common.back')} onClick={async () => { await flush().catch(() => {}); nav('/studio/docs'); }}><Back className="size-5" /></IconButton>
          <input value={title} onChange={(e) => setTitle(e.target.value)} disabled={locked} className="flex-1 min-w-0 bg-transparent text-base sm:text-lg font-bold outline-none rounded-lg px-2 h-10 hover:bg-elevated focus:bg-elevated" dir="auto" aria-label={t('common.name')} />
          <SaveState state={state} />
          <Button variant="ghost" size="sm" icon={locked ? <Unlock className="size-4" /> : <Lock className="size-4" />} onClick={async () => { const r = await patch(`/api/studio/projects/${p.id}`, { is_locked: !locked }); setP(r.project); toast(locked ? t('lock.unlocked') : t('studio.lockedProject')); }}>
            <span className="hidden sm:inline">{locked ? t('lock.unlock') : t('lock.lock')}</span>
          </Button>
          <Button variant="primary" size="sm" icon={<FileOutput className="size-4" />} onClick={() => setExporting(true)}>{t('studio.export')}</Button>
        </div>
        <div className="flex items-center gap-0.5 px-2 sm:px-4 pb-2 overflow-x-auto" role="toolbar" aria-label={t('docs.toolbar')}>
          <B icon={<Undo2 />} label={t('docs.undo')} onClick={() => cmd('undo')} />
          <B icon={<Redo2 />} label={t('docs.redo')} onClick={() => cmd('redo')} />
          <span className="mx-1 h-6 border-s border-line" />
          <Select aria-label={t('docs.style')} disabled={locked} className="!h-8 text-xs" onMouseDown={remember} onChange={(e) => { cmd('formatBlock', e.target.value); e.target.value = ''; }} defaultValue="">
            <option value="" disabled>{t('docs.style')}</option><option value="P">{t('docs.normal')}</option><option value="H1">{t('docs.h1')}</option><option value="H2">{t('docs.h2')}</option><option value="H3">{t('docs.h3')}</option><option value="BLOCKQUOTE">{t('docs.quote')}</option>
          </Select>
          <Select aria-label={t('docs.fontSize')} disabled={locked} className="!h-8 text-xs" onMouseDown={remember} onChange={(e) => { cmd('fontSize', e.target.value); e.target.value = ''; }} defaultValue="">
            <option value="" disabled>{t('docs.fontSize')}</option>{[['1', '10'], ['2', '13'], ['3', '16'], ['4', '18'], ['5', '24'], ['6', '32'], ['7', '48']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
          <Select aria-label={t('docs.font')} disabled={locked} className="!h-8 text-xs" onMouseDown={remember} onChange={(e) => { cmd('fontName', e.target.value); e.target.value = ''; }} defaultValue="">
            <option value="" disabled>{t('docs.font')}</option>{['Cairo', 'Tajawal', 'Arial', 'Georgia', 'Times New Roman', 'Courier New'].map((f) => <option key={f} value={f}>{f}</option>)}
          </Select>
          <span className="mx-1 h-6 border-s border-line" />
          <B icon={<Bold />} label={t('docs.bold')} onClick={() => cmd('bold')} />
          <B icon={<Italic />} label={t('docs.italic')} onClick={() => cmd('italic')} />
          <B icon={<Underline />} label={t('docs.underline')} onClick={() => cmd('underline')} />
          <B icon={<Strikethrough />} label={t('docs.strike')} onClick={() => cmd('strikeThrough')} />
          <label className="relative size-8 inline-flex items-center justify-center rounded-xl hover:bg-elevated cursor-pointer text-muted" title={t('docs.textColor')} onMouseDown={remember}><Baseline className="size-4" /><input type="color" disabled={locked} className="absolute inset-0 opacity-0 cursor-pointer" onChange={(e) => cmd('foreColor', e.target.value)} aria-label={t('docs.textColor')} /></label>
          <label className="relative size-8 inline-flex items-center justify-center rounded-xl hover:bg-elevated cursor-pointer text-muted" title={t('docs.highlight')} onMouseDown={remember}><Highlighter className="size-4" /><input type="color" disabled={locked} defaultValue="#fde047" className="absolute inset-0 opacity-0 cursor-pointer" onChange={(e) => cmd('hiliteColor', e.target.value)} aria-label={t('docs.highlight')} /></label>
          <B icon={<Eraser />} label={t('docs.clear')} onClick={() => cmd('removeFormat')} />
          <span className="mx-1 h-6 border-s border-line" />
          <B icon={<AlignRight />} label={t('docs.alignRight')} onClick={() => cmd('justifyRight')} />
          <B icon={<AlignCenter />} label={t('docs.alignCenter')} onClick={() => cmd('justifyCenter')} />
          <B icon={<AlignLeft />} label={t('docs.alignLeft')} onClick={() => cmd('justifyLeft')} />
          <B icon={<AlignJustify />} label={t('docs.justify')} onClick={() => cmd('justifyFull')} />
          <B icon={<List />} label={t('docs.bullets')} onClick={() => cmd('insertUnorderedList')} />
          <B icon={<ListOrdered />} label={t('docs.numbers')} onClick={() => cmd('insertOrderedList')} />
          <B icon={<Indent />} label={t('docs.indent')} onClick={() => cmd('indent')} />
          <B icon={<Outdent />} label={t('docs.outdent')} onClick={() => cmd('outdent')} />
          <B icon={<Quote />} label={t('docs.quote')} onClick={() => cmd('formatBlock', 'BLOCKQUOTE')} />
          <span className="mx-1 h-6 border-s border-line" />
          <B icon={<Link2 />} label={t('docs.link')} onClick={link} />
          <B icon={<ImageIcon />} label={t('docs.image')} onClick={() => { remember(); setPicker('image'); }} />
          <B icon={<Film />} label={t('docs.video')} onClick={() => { remember(); setPicker('video'); }} />
          <B icon={<Music />} label={t('docs.audio')} onClick={() => { remember(); setPicker('audio'); }} />
          <B icon={<Table />} label={t('docs.table')} onClick={table} />
          <B icon={<Minus />} label={t('docs.hr')} onClick={() => cmd('insertHorizontalRule')} />
          <span className="mx-1 h-6 border-s border-line" />
          <B icon={<Pilcrow />} label={content.dir === 'rtl' ? t('docs.ltr') : t('docs.rtl')} active={content.dir === 'ltr'} onClick={() => setContent({ ...content, dir: content.dir === 'rtl' ? 'ltr' : 'rtl' })} />
          <Select aria-label={t('docs.pageSize')} disabled={locked} className="!h-8 text-xs" value={content.pageSize} onChange={(e) => setContent({ ...content, pageSize: e.target.value as any })}><option value="A4">A4</option><option value="Letter">Letter</option></Select>
        </div>
      </div>
      {locked && <div className="mx-auto max-w-3xl mt-4 rounded-xl border border-violet-500/40 bg-violet-500/10 px-4 py-2.5 text-sm flex items-center gap-2"><Lock className="size-4 text-violet-400" />{t('studio.lockedBanner')}</div>}
      <div className="py-6 sm:py-10 px-2 overflow-x-auto bg-elevated/30 min-h-[calc(100vh-10rem)]">
        <div ref={ed} contentEditable={!locked} suppressContentEditableWarning dir={content.dir} onInput={sync} onBlur={() => { remember(); sync(); }} onKeyUp={remember} onMouseUp={remember} onPaste={onPaste}
          data-testid="doc-editor"
          className={cx('doc-page mx-auto bg-white text-slate-900 shadow-2xl shadow-black/30 rounded-sm outline-none', locked && 'cursor-default')}
          style={{ width: size.w, maxWidth: '100%', minHeight: size.h, padding: 'clamp(24px, 9%, 72px)' }} />
        <p className="text-center text-xs text-faint mt-4">{t('docs.words', { n: (ed.current?.innerText || content.html.replace(/<[^>]+>/g, ' ')).split(/\s+/).filter(Boolean).length })}</p>
      </div>
      <MediaPicker open={!!picker} multiple onClose={() => setPicker(null)} onPick={addMedia}
        categories={picker === 'image' ? ['image', 'gif'] : picker === 'video' ? ['video'] : ['audio']} />
      <ExportDialog open={exporting} onClose={() => setExporting(false)} run={runExp} options={[
        { id: 'docx', label: 'Word (DOCX)', desc: t('docs.exp.docx'), icon: <FileType2 className="size-4" /> },
        { id: 'pdf', label: 'PDF', desc: t('docs.exp.pdf'), icon: <FileText className="size-4" /> },
        { id: 'html', label: 'HTML', desc: t('docs.exp.html'), icon: <FileCode2 className="size-4" /> },
        { id: 'png', label: t('docs.exp.imagesLabel'), desc: t('docs.exp.images'), icon: <Images className="size-4" /> },
      ]} />
    </div>
  );
}
