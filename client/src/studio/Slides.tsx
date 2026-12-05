import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Presentation, Plus, Type, Square, Circle, Triangle, Star, Minus, ArrowRight as ArrowShape, Image as ImageIcon, Film, Music, Play, FileOutput, Copy, Trash2,
  ChevronUp, ChevronDown, ArrowLeft, ArrowRight, Undo2, Redo2, Lock, Unlock, Palette, BringToFront, SendToBack, FileText, Images, Clapperboard, AlignLeft, AlignCenter, AlignRight, Bold, Italic, Underline,
} from 'lucide-react';
import { Button, IconButton, Input, Menu, Select, Spinner, Textarea, Toggle, cx } from '../components/ui';
import { get, patch, api } from '../lib/api';
import { usePrefs } from '../lib/i18n';
import { useToast } from '../context/Toast';
import { useJobs } from '../context/Jobs';
import { ProjectList } from './ProjectList';
import { ExportDialog } from './ExportDialog';
import { MediaPicker, SaveState, imagesForm, rasterize, runExport, uid, useAutosave } from './shared';
import { SLIDE_THEMES, slidesTemplate, titleSlide, contentSlide, mediaSlide, blankSlide, type SlideTheme } from './templates';
import { SLIDE_H, SLIDE_W, type Slide, type SlideElement, type SlidesContent } from './types';
import { SlideStatic, bgCss, elStyle, ElementBody } from './SlideView';
import { Presenter } from './Presenter';
import type { FileItem, StudioProject } from '../lib/types';

export function SlidesPage() {
  const { t, lang } = usePrefs();
  const tpls = [{ id: 'blank', label: t('slides.tpl.blank') }, ...SLIDE_THEMES.map((th) => ({ id: th.id, label: lang === 'ar' ? th.nameAr : th.nameEn }))];
  return (
    <ProjectList kind="slides" basePath="/studio/slides" title={t('nav.slides')} desc={t('slides.desc')} icon={<Presentation className="size-5" />}
      templates={tpls.map((x) => {
        const c = slidesTemplate(x.id, lang);
        return { id: x.id, label: x.label, content: () => slidesTemplate(x.id, lang), preview: <PreviewFit slide={c.slides[0]} /> };
      })} />
  );
}

function PreviewFit({ slide }: { slide: Slide }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => { const el = ref.current; if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect(); }, []);
  return <div ref={ref} className="size-full pointer-events-none">{w > 0 && <SlideStatic slide={slide} width={w} mode="thumb" />}</div>;
}

const SHAPES: { shape: SlideElement['shape']; icon: React.ReactNode; k: string }[] = [
  { shape: 'rect', icon: <Square />, k: 'rect' }, { shape: 'roundRect', icon: <Square className="rounded" />, k: 'roundRect' }, { shape: 'ellipse', icon: <Circle />, k: 'ellipse' },
  { shape: 'triangle', icon: <Triangle />, k: 'triangle' }, { shape: 'star', icon: <Star />, k: 'star' }, { shape: 'arrow', icon: <ArrowShape />, k: 'arrow' }, { shape: 'line', icon: <Minus />, k: 'line' },
];

export function SlidesEditor() {
  const { id } = useParams();
  const { t, lang, dir: uiDir } = usePrefs();
  const toast = useToast();
  const nav = useNavigate();
  const jobs = useJobs();
  const [p, setP] = useState<StudioProject | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContentRaw] = useState<SlidesContent | null>(null);
  const [cur, setCur] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const [picker, setPicker] = useState<null | { kind: 'image' | 'video' | 'audio' | 'bg' }>(null);
  const [presenting, setPresenting] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [renderMode, setRenderMode] = useState<null | 'export-poster' | 'export-static'>(null);
  const past = useRef<string[]>([]); const future = useRef<string[]>([]);

  useEffect(() => {
    get(`/api/studio/projects/${id}`).then((r) => {
      setP(r.project); setTitle(r.project.title);
      const c = r.project.content_json as SlidesContent;
      setContentRaw({ version: 1, dir: c.dir || (lang === 'ar' ? 'rtl' : 'ltr'), slides: c.slides?.length ? c.slides : [blankSlide(SLIDE_THEMES[2])] });
    }).catch((e) => { toast(e.message, 'error'); nav('/studio/slides'); });
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const locked = !!p?.is_locked;
  const { state, flush } = useAutosave(p?.id, { title, content_json: content }, !!p && !locked, p?.updated_at, (e) => toast(e.code === 'stale' ? t('studio.stale') : e.message, 'error'));
  const setContent = useCallback((fn: (c: SlidesContent) => SlidesContent, record = true) => {
    setContentRaw((c) => { if (!c) return c; if (record) { past.current.push(JSON.stringify(c)); if (past.current.length > 60) past.current.shift(); future.current = []; } return fn(c); });
  }, []);
  const undo = () => { const prev = past.current.pop(); if (prev && content) { future.current.push(JSON.stringify(content)); setContentRaw(JSON.parse(prev)); } };
  const redo = () => { const nx = future.current.pop(); if (nx && content) { past.current.push(JSON.stringify(content)); setContentRaw(JSON.parse(nx)); } };

  const slide = content?.slides[Math.min(cur, (content?.slides.length ?? 1) - 1)];
  const selEl = slide?.elements.find((e) => e.id === sel) ?? null;
  const updSlide = (patchS: Partial<Slide>, record = true) => setContent((c) => ({ ...c, slides: c.slides.map((s, i) => (i === cur ? { ...s, ...patchS } : s)) }), record);
  const updEl = (eid: string, pe: Partial<SlideElement>, record = true) => setContent((c) => ({ ...c, slides: c.slides.map((s, i) => (i === cur ? { ...s, elements: s.elements.map((e) => (e.id === eid ? { ...e, ...pe } : e)) } : s)) }), record);
  const addEl = (el: SlideElement) => { setContent((c) => ({ ...c, slides: c.slides.map((s, i) => (i === cur ? { ...s, elements: [...s.elements, el] } : s)) })); setSel(el.id); };
  const delEl = (eid: string) => { setContent((c) => ({ ...c, slides: c.slides.map((s, i) => (i === cur ? { ...s, elements: s.elements.filter((e) => e.id !== eid) } : s)) })); setSel(null); };
  const order = (eid: string, front: boolean) => setContent((c) => ({ ...c, slides: c.slides.map((s, i) => { if (i !== cur) return s; const e = s.elements.find((x) => x.id === eid)!; const rest = s.elements.filter((x) => x.id !== eid); return { ...s, elements: front ? [...rest, e] : [e, ...rest] }; }) }));
  const theme = (): SlideTheme => SLIDE_THEMES.find((th) => JSON.stringify(th.bg) === JSON.stringify(slide?.background)) ?? SLIDE_THEMES[0];
  const addSlide = (kind: 'title' | 'content' | 'media' | 'blank') => {
    const th = theme();
    const s = kind === 'title' ? titleSlide(th, lang) : kind === 'content' ? contentSlide(th, lang) : kind === 'media' ? mediaSlide(th, lang) : blankSlide(th);
    setContent((c) => ({ ...c, slides: [...c.slides.slice(0, cur + 1), s, ...c.slides.slice(cur + 1)] })); setCur(cur + 1); setSel(null);
  };
  const moveSlide = (from: number, d: number) => { const to = from + d; if (!content || to < 0 || to >= content.slides.length) return; setContent((c) => { const a = [...c.slides]; [a[from], a[to]] = [a[to], a[from]]; return { ...c, slides: a }; }); setCur(to); };
  const dupSlide = (i: number) => { setContent((c) => { const s = JSON.parse(JSON.stringify(c.slides[i])) as Slide; s.id = uid(); s.elements.forEach((e) => (e.id = uid())); return { ...c, slides: [...c.slides.slice(0, i + 1), s, ...c.slides.slice(i + 1)] }; }); setCur(i + 1); };
  const delSlide = (i: number) => { if (!content || content.slides.length <= 1) return; setContent((c) => ({ ...c, slides: c.slides.filter((_, k) => k !== i) })); setCur(Math.max(0, i - 1)); setSel(null); };
  const applyTheme = (th: SlideTheme, all: boolean) => setContent((c) => ({ ...c, slides: c.slides.map((s, i) => (all || i === cur ? { ...s, background: { ...th.bg }, elements: s.elements.map((e) => (e.type === 'text' ? { ...e, color: e.fontSize && e.fontSize >= 40 ? th.title : th.body } : e)) } : s)) }));

  const onPick = (fs: FileItem[]) => {
    if (!picker) return;
    if (picker.kind === 'bg') { updSlide({ background: { type: 'image', fileId: fs[0].id, color: '#000000' } }); return; }
    const kind = picker.kind;
    fs.forEach((f, k) => {
      const ratio = f.width && f.height ? f.height / f.width : 9 / 16;
      const w = kind === 'audio' ? 160 : Math.min(720, ratio > 1 ? 400 / ratio : 720); const h = kind === 'audio' ? 160 : Math.min(600, w * ratio);
      const base: SlideElement = { id: uid(), type: kind, x: (SLIDE_W - w) / 2 + k * 30, y: (SLIDE_H - h) / 2 + k * 30, w, h, fileId: f.id, fileName: f.name, fit: 'contain' };
      if (kind !== 'image') Object.assign(base, { playbackTrigger: 'on_click', repeatMode: 'once', repeatCount: 2, muted: false, volume: 1, startTimeSec: 0, endTimeSec: null });
      addEl(base);
    });
  };

  // keyboard shortcuts
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (presenting !== null || ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || (e.target as HTMLElement)?.isContentEditable) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !locked) { e.preventDefault(); delEl(sel); }
      else if (e.key === 'F5') { e.preventDefault(); setPresenting(cur); }
      else if (sel && !locked && e.key.startsWith('Arrow')) { e.preventDefault(); const st = e.shiftKey ? 10 : 1; const el = selEl!; updEl(sel, { x: el.x + (e.key === 'ArrowLeft' ? -st : e.key === 'ArrowRight' ? st : 0), y: el.y + (e.key === 'ArrowUp' ? -st : e.key === 'ArrowDown' ? st : 0) }); }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });

  // ---------- exports ----------
  const renderSlides = async (mode: 'export-poster' | 'export-static', ratio: number, progress: (p: number, l?: string) => void) => {
    setRenderMode(mode);
    await new Promise((r) => setTimeout(r, 60));
    const host = document.getElementById('slides-export-host')!;
    await Promise.all([...host.querySelectorAll('img')].map((im) => (im.complete ? null : new Promise((r) => { im.onload = im.onerror = r; }))));
    await document.fonts?.ready;
    const nodes = [...host.querySelectorAll<HTMLElement>('[data-export-slide]')];
    const out: Blob[] = [];
    try {
      for (const [k, n] of nodes.entries()) { out.push(await rasterize(n, { width: SLIDE_W, height: SLIDE_H, pixelRatio: ratio })); progress(5 + Math.round(((k + 1) / nodes.length) * 70), t('slides.renderingN', { i: k + 1, n: nodes.length })); }
    } finally { setRenderMode(null); }
    return out;
  };
  const runExp = async (fmt: string, save: boolean, progress: (p: number, l?: string) => void) => {
    try {
      await flush();
      if (fmt === 'pptx') { progress(30); const r = await runExport(`/api/studio/projects/${p!.id}/export/pptx${save ? '?save=1' : ''}`, {}, `${title}.pptx`, save); if (r.info?.skippedMedia?.length) toast(t('studio.skippedMedia', { n: r.info.skippedMedia.length }), 'info'); }
      else if (fmt === 'pdf' || fmt === 'png') {
        const imgs = await renderSlides('export-poster', 1.5, progress);
        progress(80, t('studio.uploading'));
        const f = fmt === 'pdf' ? 'pdf' : imgs.length > 1 ? 'zip' : 'png';
        await runExport('/api/studio/export/images', imagesForm(imgs, { format: f, name: title, pageWidthPt: 960, imageFormat: 'png' }), `${title}.${f}`, save);
      } else {
        const height = fmt === 'mp4-1080' ? 1080 : 720;
        const imgs = await renderSlides('export-static', height / SLIDE_H, progress);
        progress(85, t('studio.uploading'));
        const fd = new FormData();
        imgs.forEach((b, i) => fd.append('slides', b, `slide-${i + 1}.png`));
        fd.append('manifest', JSON.stringify({ height, saveToFiles: save, slides: content!.slides.map((s) => ({ duration: s.duration || 5, transition: s.transition || 'none', media: s.elements.filter((e) => e.type === 'video' || e.type === 'audio') })) }));
        await api('POST', `/api/studio/projects/${p!.id}/render-video`, fd);
        jobs.track();
        progress(100);
        toast(t('slides.mp4Started'), 'success');
        return;
      }
      progress(100);
      toast(save ? t('studio.savedToast') : t('studio.exported'), 'success');
    } catch (e: any) { toast(e.message, 'error'); throw e; }
  };

  if (!p || !content || !slide) return <div className="py-20 flex justify-center"><Spinner /></div>;
  const Back = uiDir === 'rtl' ? ArrowRight : ArrowLeft;
  const slideJob = jobs.jobs.find((j) => j.job_type === 'slides_video' && j.options?.projectId === p.id && (j.status === 'queued' || j.status === 'processing'));

  return (
    <div className="-mx-3 sm:-mx-6 -my-5 sm:-my-7 flex flex-col min-h-[calc(100vh-4rem)]">
      {/* top bar */}
      <div className="sticky top-16 z-20 bg-panel/95 backdrop-blur border-b border-line">
        <div className="flex items-center gap-2 px-3 sm:px-5 h-14">
          <IconButton label={t('common.back')} onClick={async () => { await flush().catch(() => {}); nav('/studio/slides'); }}><Back className="size-5" /></IconButton>
          <input value={title} onChange={(e) => setTitle(e.target.value)} disabled={locked} className="flex-1 min-w-0 bg-transparent text-base sm:text-lg font-bold outline-none rounded-lg px-2 h-10 hover:bg-elevated focus:bg-elevated" dir="auto" aria-label={t('common.name')} />
          <SaveState state={state} />
          {slideJob && <span className="hidden md:inline text-xs text-sky-400 font-semibold">{t('slides.rendering', { p: slideJob.progress })}</span>}
          <Button variant="ghost" size="sm" icon={locked ? <Unlock className="size-4" /> : <Lock className="size-4" />} onClick={async () => { const r = await patch(`/api/studio/projects/${p.id}`, { is_locked: !locked }); setP(r.project); }}><span className="hidden sm:inline">{locked ? t('lock.unlock') : t('lock.lock')}</span></Button>
          <Button variant="secondary" size="sm" icon={<Play className="size-4" />} onClick={() => setPresenting(cur)} data-testid="present-btn"><span className="hidden sm:inline">{t('slides.present')}</span></Button>
          <Button variant="primary" size="sm" icon={<FileOutput className="size-4" />} onClick={() => setExporting(true)}><span className="hidden sm:inline">{t('studio.export')}</span></Button>
        </div>
        <div className="flex items-center gap-1 px-2 sm:px-4 pb-2 overflow-x-auto" role="toolbar">
          <IconButton label={t('docs.undo')} onClick={undo} disabled={locked || !past.current.length} className="size-8"><Undo2 className="size-4" /></IconButton>
          <IconButton label={t('docs.redo')} onClick={redo} disabled={locked || !future.current.length} className="size-8"><Redo2 className="size-4" /></IconButton>
          <span className="mx-1 h-6 border-s border-line" />
          <Menu trigger={(o) => <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={o} disabled={locked}>{t('slides.newSlide')}</Button>} items={[
            { label: t('slides.layout.title'), onClick: () => addSlide('title') }, { label: t('slides.layout.content'), onClick: () => addSlide('content') },
            { label: t('slides.layout.media'), onClick: () => addSlide('media') }, { label: t('slides.layout.blank'), onClick: () => addSlide('blank') },
          ]} />
          <Button size="sm" variant="ghost" icon={<Type className="size-4" />} disabled={locked} onClick={() => addEl({ id: uid(), type: 'text', x: 240, y: 300, w: 800, h: 110, text: t('slides.newText'), fontSize: 40, color: theme().title, align: 'center', dir: 'auto' })}>{t('slides.text')}</Button>
          <Menu trigger={(o) => <Button size="sm" variant="ghost" icon={<Square className="size-4" />} onClick={o} disabled={locked}>{t('slides.shape')}</Button>} items={SHAPES.map((s) => ({
            label: t(`shape.${s.k}`), icon: s.icon, onClick: () => addEl({ id: uid(), type: 'shape', shape: s.shape, x: 540, y: 260, w: s.shape === 'line' ? 300 : 200, h: s.shape === 'line' ? 8 : 200, fill: theme().accent, stroke: 'transparent', strokeWidth: 0 }),
          }))} />
          <Button size="sm" variant="ghost" icon={<ImageIcon className="size-4" />} disabled={locked} onClick={() => setPicker({ kind: 'image' })}>{t('docs.image')}</Button>
          <Button size="sm" variant="ghost" icon={<Film className="size-4" />} disabled={locked} onClick={() => setPicker({ kind: 'video' })} data-testid="add-video">{t('docs.video')}</Button>
          <Button size="sm" variant="ghost" icon={<Music className="size-4" />} disabled={locked} onClick={() => setPicker({ kind: 'audio' })}>{t('docs.audio')}</Button>
          <Menu trigger={(o) => <Button size="sm" variant="ghost" icon={<Palette className="size-4" />} onClick={o} disabled={locked}>{t('slides.theme')}</Button>} items={SLIDE_THEMES.flatMap((th) => [
            { label: `${lang === 'ar' ? th.nameAr : th.nameEn} — ${t('slides.allSlides')}`, onClick: () => applyTheme(th, true) },
          ])} />
        </div>
      </div>
      {locked && <div className="mx-3 sm:mx-5 mt-3 rounded-xl border border-violet-500/40 bg-violet-500/10 px-4 py-2.5 text-sm flex items-center gap-2"><Lock className="size-4 text-violet-400" />{t('studio.lockedBanner')}</div>}

      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* slide list */}
        <aside className="order-2 lg:order-none lg:w-52 shrink-0 border-t lg:border-t-0 lg:border-e border-line bg-panel/50 p-2 lg:p-3 flex lg:flex-col gap-2 overflow-x-auto lg:overflow-y-auto lg:max-h-[calc(100vh-11rem)]" data-testid="slide-list">
          {content.slides.map((s, i) => (
            <div key={s.id} className="group relative shrink-0">
              <button onClick={() => { setCur(i); setSel(null); }} className={cx('block rounded-lg overflow-hidden border-2 transition w-40 lg:w-full', i === cur ? 'border-brand' : 'border-transparent hover:border-line')}>
                <PreviewFit slide={s} />
                <span className="absolute top-1 start-1 text-[10px] font-bold bg-black/60 text-white rounded px-1">{i + 1}</span>
              </button>
              {!locked && (
                <div className="absolute top-1 end-1 hidden group-hover:flex gap-0.5">
                  <button onClick={() => moveSlide(i, -1)} className="size-6 rounded bg-black/60 text-white flex items-center justify-center" aria-label={t('slides.moveUp')}><ChevronUp className="size-3.5" /></button>
                  <button onClick={() => moveSlide(i, 1)} className="size-6 rounded bg-black/60 text-white flex items-center justify-center" aria-label={t('slides.moveDown')}><ChevronDown className="size-3.5" /></button>
                  <button onClick={() => dupSlide(i)} className="size-6 rounded bg-black/60 text-white flex items-center justify-center" aria-label={t('studio.duplicate')}><Copy className="size-3.5" /></button>
                  <button onClick={() => delSlide(i)} className="size-6 rounded bg-black/60 text-red-300 flex items-center justify-center" aria-label={t('common.delete')}><Trash2 className="size-3.5" /></button>
                </div>
              )}
            </div>
          ))}
          {!locked && <button onClick={() => addSlide('content')} className="shrink-0 w-40 lg:w-full aspect-video rounded-lg border-2 border-dashed border-line text-muted hover:text-fg hover:border-brand/50 flex items-center justify-center"><Plus className="size-6" /></button>}
        </aside>

        {/* stage */}
        <div className="order-1 lg:order-none flex-1 min-w-0 p-3 sm:p-6 bg-elevated/30 flex flex-col items-center">
          <EditStage slide={slide} sel={sel} locked={locked} onSelect={setSel} onChange={updEl} />
          <div className="mt-3 w-full max-w-[1000px]"><Textarea className="w-full" rows={2} placeholder={t('slides.notesPh')} value={slide.notes || ''} disabled={locked} onChange={(e) => updSlide({ notes: e.target.value }, false)} dir="auto" aria-label={t('slides.notes')} /></div>
        </div>

        {/* inspector */}
        <aside className="order-3 lg:order-none lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-s border-line bg-panel/50 p-4 overflow-y-auto lg:max-h-[calc(100vh-11rem)] space-y-5" data-testid="inspector">
          {selEl ? <ElementInspector el={selEl} locked={locked} onChange={(pe, rec) => updEl(selEl.id, pe, rec)} onDelete={() => delEl(selEl.id)} onOrder={(f) => order(selEl.id, f)} />
            : <SlideInspector slide={slide} locked={locked} onChange={updSlide} onPickBg={() => setPicker({ kind: 'bg' })} />}
        </aside>
      </div>

      {/* offscreen export render */}
      {renderMode && (
        <div id="slides-export-host" style={{ position: 'fixed', left: -20000, top: 0, zIndex: -1 }} aria-hidden>
          {content.slides.map((s, i) => <SlideStatic key={s.id} slide={s} width={SLIDE_W} mode={renderMode} exportId={i} />)}
        </div>
      )}
      <MediaPicker open={!!picker} multiple={picker?.kind !== 'bg'} onClose={() => setPicker(null)} onPick={onPick}
        categories={picker?.kind === 'video' ? ['video'] : picker?.kind === 'audio' ? ['audio'] : ['image', 'gif']} />
      <ExportDialog open={exporting} onClose={() => setExporting(false)} run={runExp} options={[
        { id: 'pptx', label: 'PowerPoint (PPTX)', desc: t('slides.exp.pptx'), icon: <Presentation className="size-4" /> },
        { id: 'pdf', label: 'PDF', desc: t('slides.exp.pdf'), icon: <FileText className="size-4" /> },
        { id: 'mp4', label: 'MP4 · 720p', desc: t('slides.exp.mp4'), icon: <Clapperboard className="size-4" /> },
        { id: 'mp4-1080', label: 'MP4 · 1080p', desc: t('slides.exp.mp4'), icon: <Clapperboard className="size-4" /> },
        { id: 'png', label: t('docs.exp.imagesLabel'), desc: t('slides.exp.images'), icon: <Images className="size-4" /> },
      ]} />
      {presenting !== null && <Presenter slides={content.slides} start={presenting} onClose={() => setPresenting(null)} />}
    </div>
  );
}

/** Interactive 1280×720 stage scaled to fit; drag to move, corner handles to resize, double-click text to edit. */
function EditStage({ slide, sel, locked, onSelect, onChange }: { slide: Slide; sel: string | null; locked: boolean; onSelect: (id: string | null) => void; onChange: (id: string, p: Partial<SlideElement>, record?: boolean) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(800);
  const [editing, setEditing] = useState<string | null>(null);
  const drag = useRef<{ id: string; kind: 'move' | 'nw' | 'ne' | 'sw' | 'se'; sx: number; sy: number; el: SlideElement; moved: boolean } | null>(null);
  useLayoutEffect(() => { const el = wrap.current!; const ro = new ResizeObserver(() => setW(Math.min(1000, el.clientWidth))); ro.observe(el); setW(Math.min(1000, el.clientWidth)); return () => ro.disconnect(); }, []);
  useEffect(() => { setEditing(null); }, [slide.id]);
  const s = w / SLIDE_W;
  const down = (e: React.PointerEvent, el: SlideElement, kind: 'move' | 'nw' | 'ne' | 'sw' | 'se') => {
    e.stopPropagation(); onSelect(el.id);
    if (locked || editing === el.id) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: el.id, kind, sx: e.clientX, sy: e.clientY, el: { ...el }, moved: false };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    const dx = (e.clientX - d.sx) / s, dy = (e.clientY - d.sy) / s;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 2) return;
    const first = !d.moved; d.moved = true;
    const o = d.el; let { x, y, w: ww, h } = o;
    if (d.kind === 'move') { x = o.x + dx; y = o.y + dy; }
    else {
      if (d.kind.includes('e')) ww = Math.max(20, o.w + dx); if (d.kind.includes('s')) h = Math.max(8, o.h + dy);
      if (d.kind.includes('w')) { ww = Math.max(20, o.w - dx); x = o.x + o.w - ww; }
      if (d.kind.includes('n')) { h = Math.max(8, o.h - dy); y = o.y + o.h - h; }
      if (e.shiftKey && o.h > 0) { const r = o.w / o.h; h = ww / r; }
    }
    onChange(d.id, { x: Math.round(x), y: Math.round(y), w: Math.round(ww), h: Math.round(h) }, first);
  };
  const up = () => { drag.current = null; };
  return (
    <div ref={wrap} className="w-full flex justify-center">
      <div dir="ltr" style={{ width: w, height: SLIDE_H * s }} className="relative shadow-2xl shadow-black/30 rounded-md overflow-hidden" onPointerDown={() => { onSelect(null); setEditing(null); }} onPointerMove={move} onPointerUp={up} data-testid="slide-stage">
        <div dir="ltr" style={{ width: SLIDE_W, height: SLIDE_H, transform: `scale(${s})`, transformOrigin: '0 0', position: 'relative', ...bgCss(slide.background) }}>
          {slide.elements.map((el) => (
            <div key={el.id} style={{ ...elStyle(el), cursor: locked ? 'default' : editing === el.id ? 'text' : 'move', outline: sel === el.id ? `${2 / s}px solid #3b82f6` : undefined, outlineOffset: 2 / s }}
              onPointerDown={(e) => down(e, el, 'move')} onDoubleClick={() => !locked && el.type === 'text' && setEditing(el.id)} data-el-type={el.type} data-el-id={el.id}>
              {editing === el.id && el.type === 'text' ? (
                <textarea autoFocus value={el.text || ''} onChange={(e) => onChange(el.id, { text: e.target.value }, false)} onBlur={() => setEditing(null)} onPointerDown={(e) => e.stopPropagation()} dir={el.dir || 'auto'}
                  style={{ width: '100%', height: '100%', resize: 'none', background: 'rgba(0,0,0,.15)', outline: 'none', border: 0, padding: 6, fontSize: el.fontSize, color: el.color, fontWeight: el.bold ? 700 : 400, fontStyle: el.italic ? 'italic' : 'normal', textAlign: el.align || 'center', fontFamily: el.fontFamily || 'Cairo, Inter, sans-serif', lineHeight: 1.35 }} />
              ) : <div style={{ width: '100%', height: '100%', pointerEvents: 'none' }}><ElementBody el={el} mode="edit" /></div>}
              {sel === el.id && !locked && editing !== el.id && (['nw', 'ne', 'sw', 'se'] as const).map((k) => (
                <span key={k} onPointerDown={(e) => down(e, el, k)} style={{ position: 'absolute', width: 14 / s, height: 14 / s, background: '#fff', border: `${2 / s}px solid #3b82f6`, borderRadius: 3 / s, [k.includes('n') ? 'top' : 'bottom']: -7 / s, [k.includes('w') ? 'left' : 'right']: -7 / s, cursor: `${k}-resize` }} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block"><span className="block text-xs font-semibold text-muted mb-1">{label}</span>{children}</label>; }
const num = (v: string, d = 0) => (Number.isFinite(+v) && v !== '' ? +v : d);
function ColorIn({ value, onChange, disabled, label }: { value?: string | null; onChange: (v: string) => void; disabled?: boolean; label: string }) {
  return <input type="color" aria-label={label} disabled={disabled} value={value && /^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)} className="h-9 w-full rounded-lg border border-line bg-panel cursor-pointer" />;
}

function SlideInspector({ slide, locked, onChange, onPickBg }: { slide: Slide; locked: boolean; onChange: (p: Partial<Slide>, rec?: boolean) => void; onPickBg: () => void }) {
  const { t } = usePrefs();
  const bg = slide.background;
  return (
    <>
      <h3 className="text-sm font-bold">{t('slides.slideProps')}</h3>
      <Field label={t('slides.background')}>
        <Select className="w-full" disabled={locked} value={bg.type} onChange={(e) => { const v = e.target.value; if (v === 'image') onPickBg(); else onChange({ background: v === 'gradient' ? { type: 'gradient', from: bg.from || '#0f172a', to: bg.to || '#6366f1', angle: bg.angle ?? 135 } : { type: 'color', color: bg.color || '#ffffff' } }); }}>
          <option value="color">{t('slides.bg.color')}</option><option value="gradient">{t('slides.bg.gradient')}</option><option value="image">{t('slides.bg.image')}</option>
        </Select>
      </Field>
      {bg.type === 'color' && <Field label={t('slides.color')}><ColorIn label={t('slides.color')} disabled={locked} value={bg.color} onChange={(v) => onChange({ background: { ...bg, color: v } }, false)} /></Field>}
      {bg.type === 'gradient' && (
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('slides.from')}><ColorIn label={t('slides.from')} disabled={locked} value={bg.from} onChange={(v) => onChange({ background: { ...bg, from: v } }, false)} /></Field>
          <Field label={t('slides.to')}><ColorIn label={t('slides.to')} disabled={locked} value={bg.to} onChange={(v) => onChange({ background: { ...bg, to: v } }, false)} /></Field>
          <div className="col-span-2"><Field label={`${t('slides.angle')} ${bg.angle ?? 135}°`}><input type="range" min={0} max={360} disabled={locked} value={bg.angle ?? 135} onChange={(e) => onChange({ background: { ...bg, angle: +e.target.value } }, false)} className="w-full" /></Field></div>
        </div>
      )}
      {bg.type === 'image' && <Button size="sm" variant="outline" disabled={locked} icon={<ImageIcon className="size-4" />} onClick={onPickBg}>{t('slides.changeImage')}</Button>}
      <Field label={t('slides.transition')}>
        <Select className="w-full" disabled={locked} value={slide.transition || 'none'} onChange={(e) => onChange({ transition: e.target.value as any })}>
          {['none', 'fade', 'slide', 'zoom'].map((x) => <option key={x} value={x}>{t(`slides.tr.${x}`)}</option>)}
        </Select>
      </Field>
      <Field label={t('slides.duration')}><Input type="number" min={0.5} max={600} step={0.5} disabled={locked} value={slide.duration ?? 5} onChange={(e) => onChange({ duration: num(e.target.value, 5) }, false)} dir="ltr" /></Field>
      <p className="text-xs text-faint">{t('slides.durationHint')}</p>
    </>
  );
}

function ElementInspector({ el, locked, onChange, onDelete, onOrder }: { el: SlideElement; locked: boolean; onChange: (p: Partial<SlideElement>, rec?: boolean) => void; onDelete: () => void; onOrder: (front: boolean) => void }) {
  const { t } = usePrefs();
  const media = el.type === 'video' || el.type === 'audio';
  return (
    <>
      <div className="flex items-center gap-1">
        <h3 className="text-sm font-bold flex-1">{t(`slides.el.${el.type}`)}</h3>
        <IconButton label={t('slides.front')} disabled={locked} onClick={() => onOrder(true)} className="size-8"><BringToFront className="size-4" /></IconButton>
        <IconButton label={t('slides.back')} disabled={locked} onClick={() => onOrder(false)} className="size-8"><SendToBack className="size-4" /></IconButton>
        <IconButton label={t('common.delete')} disabled={locked} onClick={onDelete} className="size-8 text-red-400"><Trash2 className="size-4" /></IconButton>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {(['x', 'y', 'w', 'h'] as const).map((k) => <Field key={k} label={k.toUpperCase()}><input type="number" disabled={locked} value={Math.round(el[k])} onChange={(e) => onChange({ [k]: num(e.target.value) } as any, false)} className="w-full h-9 rounded-lg bg-panel border border-line px-2 text-sm" dir="ltr" /></Field>)}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label={`${t('slides.rotation')} ${el.rotation ?? 0}°`}><input type="range" min={-180} max={180} disabled={locked} value={el.rotation ?? 0} onChange={(e) => onChange({ rotation: +e.target.value }, false)} className="w-full" /></Field>
        <Field label={`${t('slides.opacity')} ${Math.round((el.opacity ?? 1) * 100)}%`}><input type="range" min={0.05} max={1} step={0.05} disabled={locked} value={el.opacity ?? 1} onChange={(e) => onChange({ opacity: +e.target.value }, false)} className="w-full" /></Field>
      </div>
      {el.type === 'text' && (
        <>
          <Textarea rows={3} value={el.text || ''} disabled={locked} onChange={(e) => onChange({ text: e.target.value }, false)} dir="auto" aria-label={t('slides.text')} />
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('docs.fontSize')}><input type="number" min={8} max={300} disabled={locked} value={el.fontSize ?? 32} onChange={(e) => onChange({ fontSize: num(e.target.value, 32) }, false)} className="w-full h-9 rounded-lg bg-panel border border-line px-2 text-sm" dir="ltr" /></Field>
            <Field label={t('slides.color')}><ColorIn label={t('slides.color')} disabled={locked} value={el.color} onChange={(v) => onChange({ color: v }, false)} /></Field>
          </div>
          <Field label={t('docs.font')}><Select className="w-full" disabled={locked} value={el.fontFamily || ''} onChange={(e) => onChange({ fontFamily: e.target.value || undefined })}><option value="">Cairo</option>{['Inter', 'Arial', 'Georgia', 'Times New Roman', 'Courier New'].map((f) => <option key={f} value={f}>{f}</option>)}</Select></Field>
          <div className="flex flex-wrap gap-1">
            <IconButton label={t('docs.bold')} active={el.bold} disabled={locked} onClick={() => onChange({ bold: !el.bold })} className="size-8"><Bold className="size-4" /></IconButton>
            <IconButton label={t('docs.italic')} active={el.italic} disabled={locked} onClick={() => onChange({ italic: !el.italic })} className="size-8"><Italic className="size-4" /></IconButton>
            <IconButton label={t('docs.underline')} active={el.underline} disabled={locked} onClick={() => onChange({ underline: !el.underline })} className="size-8"><Underline className="size-4" /></IconButton>
            <span className="mx-1 border-s border-line" />
            {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]] as const).map(([a, I]) => <IconButton key={a} label={t(`docs.align${a[0].toUpperCase()}${a.slice(1)}`)} active={(el.align || 'center') === a} disabled={locked} onClick={() => onChange({ align: a })} className="size-8"><I className="size-4" /></IconButton>)}
          </div>
          <div className="grid grid-cols-2 gap-2 items-end">
            <Field label={t('slides.textBg')}><ColorIn label={t('slides.textBg')} disabled={locked} value={el.bg} onChange={(v) => onChange({ bg: v }, false)} /></Field>
            <Button size="sm" variant="ghost" disabled={locked || !el.bg} onClick={() => onChange({ bg: null })}>{t('slides.noBg')}</Button>
          </div>
        </>
      )}
      {el.type === 'shape' && (
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('slides.fill')}><ColorIn label={t('slides.fill')} disabled={locked} value={el.fill} onChange={(v) => onChange({ fill: v }, false)} /></Field>
          <Field label={t('slides.stroke')}><ColorIn label={t('slides.stroke')} disabled={locked} value={el.stroke} onChange={(v) => onChange({ stroke: v, strokeWidth: el.strokeWidth || 3 }, false)} /></Field>
          <Field label={t('slides.strokeWidth')}><input type="number" min={0} max={40} disabled={locked} value={el.strokeWidth ?? 0} onChange={(e) => onChange({ strokeWidth: num(e.target.value) }, false)} className="w-full h-9 rounded-lg bg-panel border border-line px-2 text-sm" dir="ltr" /></Field>
        </div>
      )}
      {(el.type === 'image' || el.type === 'video') && (
        <Field label={t('slides.fit')}><Select className="w-full" disabled={locked} value={el.fit || 'contain'} onChange={(e) => onChange({ fit: e.target.value as any })}><option value="contain">{t('slides.fitContain')}</option><option value="cover">{t('slides.fitCover')}</option></Select></Field>
      )}
      {media && (
        <div className="space-y-3 rounded-xl border border-line p-3" data-testid="playback-settings">
          <p className="text-xs text-faint truncate" dir="auto">{el.fileName}</p>
          <Field label={t('slides.trigger')}>
            <Select className="w-full" disabled={locked} value={el.playbackTrigger || 'auto'} onChange={(e) => onChange({ playbackTrigger: e.target.value as any })} data-testid="trigger-select">
              <option value="auto">{t('slides.trig.auto')}</option><option value="delay">{t('slides.trig.delay')}</option><option value="on_click">{t('slides.trig.on_click')}</option>
            </Select>
          </Field>
          {el.playbackTrigger === 'delay' && <Field label={t('slides.delaySec')}><Input type="number" min={0} max={600} step={0.5} disabled={locked} value={el.delaySec ?? 0} onChange={(e) => onChange({ delaySec: num(e.target.value) }, false)} dir="ltr" /></Field>}
          <Field label={t('slides.repeat')}>
            <Select className="w-full" disabled={locked} value={el.repeatMode || (el.loop ? 'infinite' : 'once')} onChange={(e) => onChange({ repeatMode: e.target.value as any, loop: e.target.value === 'infinite' })} data-testid="repeat-select">
              <option value="once">{t('loop.once')}</option><option value="infinite">{t('loop.infinite')}</option><option value="count">{t('loop.countN')}</option>
            </Select>
          </Field>
          {el.repeatMode === 'count' && <Field label={t('slides.repeatCount')}><Input type="number" min={1} max={100} disabled={locked} value={el.repeatCount ?? 2} onChange={(e) => onChange({ repeatCount: Math.max(1, Math.min(100, num(e.target.value, 2))) }, false)} dir="ltr" /></Field>}
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('slides.startAt')}><Input type="number" min={0} step={0.5} disabled={locked} value={el.startTimeSec ?? 0} onChange={(e) => onChange({ startTimeSec: num(e.target.value) }, false)} dir="ltr" /></Field>
            <Field label={t('slides.endAt')}><Input type="number" min={0} step={0.5} disabled={locked} value={el.endTimeSec ?? ''} placeholder={t('slides.toEnd')} onChange={(e) => onChange({ endTimeSec: e.target.value === '' ? null : num(e.target.value) }, false)} dir="ltr" /></Field>
          </div>
          <Toggle checked={!!el.muted} onChange={(v) => onChange({ muted: v })} label={t('slides.muted')} disabled={locked} />
          {!el.muted && <Field label={`${t('slides.volume')} ${Math.round((el.volume ?? 1) * 100)}%`}><input type="range" min={0} max={1} step={0.05} disabled={locked} value={el.volume ?? 1} onChange={(e) => onChange({ volume: +e.target.value }, false)} className="w-full" /></Field>}
        </div>
      )}
    </>
  );
}
