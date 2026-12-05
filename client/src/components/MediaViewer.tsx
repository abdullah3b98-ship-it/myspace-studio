import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, RotateCw, Maximize, Minimize, Download, Info, Film, FileOutput, Link2, Play, Scan, Square } from 'lucide-react';
import { IconButton, Button, Menu } from './ui';
import { usePrefs } from '../lib/i18n';
import { CATEGORY_META, formatBytes, formatDuration } from '../lib/format';
import { LoopControl, useRepeat, type RepeatState } from './LoopControl';
import { get } from '../lib/api';
import { usePlayer } from '../context/Player';
import type { FileItem } from '../lib/types';

export interface ViewerUrls { content: (f: FileItem) => string; download: (f: FileItem) => string; thumb: (f: FileItem) => string | null }
export const ownerUrls: ViewerUrls = {
  content: (f) => `/api/files/${f.id}/content`,
  download: (f) => `/api/files/${f.id}/content?download=1`,
  thumb: (f) => (f.has_thumb ? `/api/files/${f.id}/thumb` : null),
};

interface Props {
  files: FileItem[]; index: number; onIndex: (i: number) => void; onClose: () => void; urls?: ViewerUrls; canDownload?: boolean;
  owner?: { onDownload: (f: FileItem) => void; onQuality: (f: FileItem) => void; onExport: (f: FileItem) => void; onShare: (f: FileItem) => void; onDetails: (f: FileItem) => void };
}

const TEXT_EXT = /\.(txt|md|csv|json|log|xml|yml|yaml|ini|srt|vtt)$/i;

export function MediaViewer({ files, index, onIndex, onClose, urls = ownerUrls, owner, canDownload = true }: Props) {
  const { t, dir } = usePrefs();
  const f = files[index];
  const [zoom, setZoom] = useState(1);
  const [rot, setRot] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [fs, setFs] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const player = usePlayer();

  useEffect(() => { setZoom(1); setRot(0); setPan({ x: 0, y: 0 }); setNatural(null); }, [index]);
  const prev = useCallback(() => index > 0 && onIndex(index - 1), [index, onIndex]);
  const next = useCallback(() => index < files.length - 1 && onIndex(index + 1), [index, files.length, onIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'VIDEO' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
      if (e.key === 'Escape' && !document.fullscreenElement) onClose();
      else if (e.key === 'ArrowLeft') (dir === 'rtl' ? next : prev)();
      else if (e.key === 'ArrowRight') (dir === 'rtl' ? prev : next)();
      else if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(8, z * 1.25));
      else if (e.key === '-') setZoom((z) => Math.max(0.1, z / 1.25));
    };
    const onFs = () => setFs(!!document.fullscreenElement);
    window.addEventListener('keydown', onKey); document.addEventListener('fullscreenchange', onFs);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('fullscreenchange', onFs); };
  }, [dir, next, prev, onClose]);

  if (!f) return null;
  const isVisual = f.category === 'image' || f.category === 'gif';
  const toggleFs = () => { if (document.fullscreenElement) document.exitFullscreen(); else root.current?.requestFullscreen?.(); };
  const actualSize = () => {
    if (!natural || !stage.current) return;
    const r = stage.current.getBoundingClientRect();
    const fit = Math.min(r.width / natural.w, r.height / natural.h, 1);
    setZoom(1 / fit); setPan({ x: 0, y: 0 });
  };
  const Prev = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const Next = dir === 'rtl' ? ChevronLeft : ChevronRight;

  return createPortal(
    <div ref={root} className="fixed inset-0 z-[60] bg-black/95 flex flex-col text-white anim-in">
      <div className="flex items-center gap-2 px-3 sm:px-4 h-14 shrink-0 bg-gradient-to-b from-black/80 to-transparent">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold truncate" dir="auto">{f.name}</p>
          <p className="text-[11px] text-white/60">{index + 1} / {files.length} · {formatBytes(f.size_bytes)}{f.width ? ` · ${f.width}×${f.height}` : ''}{f.duration_seconds ? ` · ${formatDuration(f.duration_seconds)}` : ''}</p>
        </div>
        {isVisual && (
          <div className="hidden sm:flex items-center gap-0.5 rounded-xl bg-white/10 p-0.5">
            <IconButton className="text-white/80 hover:text-white hover:bg-white/10" label={t('viewer.zoomOut')} onClick={() => setZoom((z) => Math.max(0.1, z / 1.25))}><ZoomOut className="size-4" /></IconButton>
            <span className="text-xs w-12 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
            <IconButton className="text-white/80 hover:text-white hover:bg-white/10" label={t('viewer.zoomIn')} onClick={() => setZoom((z) => Math.min(8, z * 1.25))}><ZoomIn className="size-4" /></IconButton>
            <IconButton className="text-white/80 hover:text-white hover:bg-white/10" label={t('viewer.fit')} onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}><Scan className="size-4" /></IconButton>
            <IconButton className="text-white/80 hover:text-white hover:bg-white/10" label={t('viewer.actual')} onClick={actualSize}><Square className="size-4" /></IconButton>
            <IconButton className="text-white/80 hover:text-white hover:bg-white/10" label={t('viewer.rotate')} onClick={() => setRot((r) => (r + 90) % 360)}><RotateCw className="size-4" /></IconButton>
          </div>
        )}
        {owner && f.category === 'video' && <IconButton className="text-white/80 hover:text-white hover:bg-white/10" label={t('action.quality')} onClick={() => owner.onQuality(f)}><Film className="size-5" /></IconButton>}
        {owner && ['image', 'gif', 'video', 'audio'].includes(f.category) && <IconButton className="text-white/80 hover:text-white hover:bg-white/10 hidden sm:inline-flex" label={t('action.export')} onClick={() => owner.onExport(f)}><FileOutput className="size-5" /></IconButton>}
        {owner && <IconButton className="text-white/80 hover:text-white hover:bg-white/10 hidden sm:inline-flex" label={t('action.share')} onClick={() => owner.onShare(f)}><Link2 className="size-5" /></IconButton>}
        {owner && <IconButton className="text-white/80 hover:text-white hover:bg-white/10" label={t('action.details')} onClick={() => owner.onDetails(f)}><Info className="size-5" /></IconButton>}
        {canDownload && <IconButton className="text-white/80 hover:text-white hover:bg-white/10" label={t('common.download')} onClick={() => owner ? owner.onDownload(f) : window.open(urls.download(f), '_self')}><Download className="size-5" /></IconButton>}
        <IconButton className="text-white/80 hover:text-white hover:bg-white/10 hidden sm:inline-flex" label={t('viewer.fullscreen')} onClick={toggleFs}>{fs ? <Minimize className="size-5" /> : <Maximize className="size-5" />}</IconButton>
        <IconButton className="text-white/80 hover:text-white hover:bg-white/10" label={t('common.close')} onClick={onClose}><X className="size-6" /></IconButton>
      </div>

      <div ref={stage} className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden select-none"
        onWheel={(e) => { if (isVisual) setZoom((z) => Math.max(0.1, Math.min(8, z * (e.deltaY < 0 ? 1.1 : 1 / 1.1)))); }}
        onPointerDown={(e) => { if (isVisual && zoom > 1) { drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y }; (e.target as Element).setPointerCapture?.(e.pointerId); } }}
        onPointerMove={(e) => { if (drag.current) setPan({ x: drag.current.px + e.clientX - drag.current.x, y: drag.current.py + e.clientY - drag.current.y }); }}
        onPointerUp={() => { drag.current = null; }}
        onDoubleClick={() => { if (isVisual) { setZoom((z) => (z > 1 ? 1 : 2)); setPan({ x: 0, y: 0 }); } }}>
        {isVisual && (
          <img key={f.id} src={urls.content(f)} alt={f.name} draggable={false} onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            className="max-w-full max-h-full object-contain transition-transform duration-150 checker"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rot}deg)`, cursor: zoom > 1 ? 'grab' : 'zoom-in' }} />
        )}
        {f.category === 'video' && <VideoStage key={f.id} file={f} urls={urls} owner={!!owner} />}
        {f.category === 'audio' && (
          <div className="flex flex-col items-center gap-6 p-6 text-center">
            <div className="size-56 sm:size-72 rounded-3xl overflow-hidden shadow-2xl grad flex items-center justify-center">
              {urls.thumb(f) ? <img src={urls.thumb(f)!} alt="" className="size-full object-cover" /> : <CATEGORY_META.audio.icon className="size-24 text-white/90" strokeWidth={1.2} />}
            </div>
            <Button variant="primary" size="lg" icon={<Play className="size-5 fill-white" />} onClick={() => {
              const audios = files.filter((x) => x.category === 'audio');
              player.playQueue(audios.map((x) => ({ id: x.id, name: x.name, src: urls.content(x), cover: urls.thumb(x), duration: x.duration_seconds })), Math.max(0, audios.findIndex((x) => x.id === f.id)));
              onClose();
            }}>{t('viewer.playInPlayer')}</Button>
            <audio src={urls.content(f)} controls className="w-[min(90vw,420px)]" />
          </div>
        )}
        {f.category === 'pdf' && <iframe title={f.name} src={urls.content(f)} className="w-full h-full bg-white" />}
        {f.category === 'document' && TEXT_EXT.test(f.name) && f.size_bytes < 2_000_000 && <TextStage url={urls.content(f)} />}
        {!isVisual && !['video', 'audio', 'pdf'].includes(f.category) && !(f.category === 'document' && TEXT_EXT.test(f.name) && f.size_bytes < 2_000_000) && (
          <div className="flex flex-col items-center gap-4 text-center p-6">
            {(() => { const I = CATEGORY_META[f.category].icon; return <I className="size-24" style={{ color: CATEGORY_META[f.category].color }} strokeWidth={1.2} />; })()}
            <p className="text-white/70 max-w-sm text-sm">{t('viewer.noPreview')}</p>
            {canDownload && <Button variant="primary" icon={<Download className="size-4" />} onClick={() => owner ? owner.onDownload(f) : window.open(urls.download(f), '_self')}>{t('common.download')} · {formatBytes(f.size_bytes)}</Button>}
          </div>
        )}
        {index > 0 && <button onClick={prev} aria-label={t('viewer.prev')} className="absolute start-2 sm:start-4 top-1/2 -translate-y-1/2 size-11 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur flex items-center justify-center"><Prev className="size-6" /></button>}
        {index < files.length - 1 && <button onClick={next} aria-label={t('viewer.next')} className="absolute end-2 sm:end-4 top-1/2 -translate-y-1/2 size-11 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur flex items-center justify-center"><Next className="size-6" /></button>}
      </div>
      {isVisual && (
        <div className="sm:hidden flex justify-center gap-2 pb-4">
          <IconButton className="text-white bg-white/10" label={t('viewer.zoomOut')} onClick={() => setZoom((z) => Math.max(0.1, z / 1.25))}><ZoomOut className="size-4" /></IconButton>
          <IconButton className="text-white bg-white/10" label={t('viewer.fit')} onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}><Scan className="size-4" /></IconButton>
          <IconButton className="text-white bg-white/10" label={t('viewer.zoomIn')} onClick={() => setZoom((z) => Math.min(8, z * 1.25))}><ZoomIn className="size-4" /></IconButton>
          <IconButton className="text-white bg-white/10" label={t('viewer.rotate')} onClick={() => setRot((r) => (r + 90) % 360)}><RotateCw className="size-4" /></IconButton>
        </div>
      )}
    </div>, document.body);
}

function VideoStage({ file, urls, owner }: { file: FileItem; urls: ViewerUrls; owner: boolean }) {
  const { t } = usePrefs();
  const ref = useRef<HTMLVideoElement>(null);
  const [sources, setSources] = useState<{ label: string; src: string }[]>([{ label: t('quality.original'), src: urls.content(file) }]);
  const [src, setSrc] = useState(urls.content(file));
  const [repeat, setRepeat] = useState<RepeatState>(() => { try { return JSON.parse(localStorage.getItem('ms_video_repeat') || '') as RepeatState; } catch { return { mode: 'once', count: 3 }; } });
  const resetRepeat = useRepeat(ref, repeat);
  useEffect(() => {
    if (!owner) return;
    get(`/api/files/${file.id}/qualities`).then((q) => {
      setSources([
        { label: `${q.source.label ?? ''} · ${t('quality.original')}`, src: urls.content(file) },
        ...q.available.filter((a: any) => a.kind === 'rendition').map((a: any) => ({ label: `${a.label} · ${a.format.toUpperCase()}`, src: `/api/renditions/${a.id}/content` })),
      ]);
    }).catch(() => {});
  }, [file.id, owner]); // eslint-disable-line react-hooks/exhaustive-deps
  const switchTo = (s: string) => {
    const v = ref.current; if (!v) return;
    const time = v.currentTime; const paused = v.paused;
    setSrc(s);
    const onMeta = () => { v.currentTime = time; if (!paused) v.play(); v.removeEventListener('loadedmetadata', onMeta); };
    v.addEventListener('loadedmetadata', onMeta);
  };
  return (
    <div className="relative w-full h-full flex items-center justify-center">
      <video ref={ref} src={src} controls autoPlay playsInline className="max-w-full max-h-full" poster={urls.thumb(file) ?? undefined} />
      <div className="absolute top-3 start-3"><LoopControl dark value={repeat} onChange={(v) => { setRepeat(v); resetRepeat(); localStorage.setItem('ms_video_repeat', JSON.stringify(v)); }} /></div>
      {sources.length > 1 && (
        <div className="absolute top-3 end-3">
          <Menu trigger={(open) => <button onClick={open} className="h-9 px-3 rounded-xl bg-black/60 backdrop-blur text-xs font-semibold flex items-center gap-1.5"><Film className="size-4" />{sources.find((s) => s.src === src)?.label ?? ''}</button>}
            items={sources.map((s) => ({ label: s.label, onClick: () => switchTo(s.src) }))} />
        </div>
      )}
    </div>
  );
}

function TextStage({ url }: { url: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => { fetch(url, { credentials: 'same-origin' }).then((r) => r.text()).then(setText).catch(() => setText('')); }, [url]);
  return <pre className="w-full h-full overflow-auto p-6 text-sm text-white/90 whitespace-pre-wrap font-mono bg-[#0b0d12]" dir="auto">{text ?? '…'}</pre>;
}
