import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Play, LockKeyhole } from 'lucide-react';
import { CATEGORY_META, extOf, formatDuration } from '../lib/format';
import type { FileItem } from '../lib/types';

type ThumbFile = Pick<FileItem, 'id' | 'name' | 'category' | 'has_thumb' | 'duration_seconds' | 'updated_at'> & Partial<FileItem>;

/**
 * Thumbnail with graceful fallback to a category icon. `src` lets public pages use their own URLs.
 * `preview` enables hover previews (owner pages only): muted inline video with scrubbing, animated GIFs,
 * and an enlarged image popover — all without opening the file.
 */
export function FileThumb({ file, big, src, preview }: { file: ThumbFile; big?: boolean; src?: string | null; preview?: boolean }) {
  const [failed, setFailed] = useState(false);
  const meta = CATEGORY_META[file.category];
  const Icon = meta.icon;
  if (file.pin_required) {
    return (
      <div className="size-full flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-brand/15 to-brand2/10">
        <LockKeyhole className={big ? 'size-12 text-brand2' : 'size-8 text-brand2'} strokeWidth={1.6} />
        {extOf(file.name) && <span className="text-[10px] font-bold uppercase tracking-wider text-brand2">{extOf(file.name)}</span>}
      </div>
    );
  }
  const url = src !== undefined ? src : file.has_thumb ? `/api/files/${file.id}/thumb` : null;
  if (url && !failed) {
    const inner = (
      <>
        <img src={url} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} className="size-full object-cover" />
        {file.category === 'video' && (
          <>
            <span className="absolute inset-0 flex items-center justify-center pointer-events-none"><span className="size-10 rounded-full bg-black/50 backdrop-blur flex items-center justify-center"><Play className="size-5 text-white fill-white ms-0.5" /></span></span>
            {file.duration_seconds ? <span className="absolute bottom-1.5 end-1.5 text-[10px] font-semibold bg-black/70 text-white rounded px-1.5 py-0.5 pointer-events-none" dir="ltr">{formatDuration(file.duration_seconds)}</span> : null}
          </>
        )}
        {file.category === 'gif' && <span className="absolute top-1.5 start-1.5 text-[10px] font-bold bg-black/70 text-white rounded px-1.5 py-0.5 pointer-events-none">GIF</span>}
      </>
    );
    if (preview && ['video', 'gif', 'image'].includes(file.category)) return <HoverPreview file={file}>{inner}</HoverPreview>;
    return <div className="relative size-full">{inner}</div>;
  }
  return (
    <div className="size-full flex flex-col items-center justify-center gap-1.5" style={{ background: `linear-gradient(135deg, ${meta.color}22, ${meta.color}08)` }}>
      <Icon className={big ? 'size-14' : 'size-9'} style={{ color: meta.color }} strokeWidth={1.5} />
      {extOf(file.name) && <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: meta.color }}>{extOf(file.name)}</span>}
    </div>
  );
}

function HoverPreview({ file, children }: { file: ThumbFile; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [active, setActive] = useState(false);
  const [frac, setFrac] = useState<number | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const content = `/api/files/${file.id}/content`;
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const enter = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { setActive(true); setRect(box.current?.getBoundingClientRect() ?? null); }, file.category === 'image' ? 450 : 250);
  };
  const leave = () => { window.clearTimeout(timer.current); setActive(false); setFrac(null); };
  const move = (e: React.PointerEvent) => {
    if (file.category !== 'video' || !active || !box.current) return;
    const r = box.current.getBoundingClientRect();
    let f = (e.clientX - r.left) / r.width;
    if (document.documentElement.dir === 'rtl') f = 1 - f;
    f = Math.min(1, Math.max(0, f));
    setFrac(f);
    const v = vid.current;
    const d = v?.duration || file.duration_seconds || 0;
    if (v && d && Number.isFinite(d)) { v.currentTime = f * d; }
  };

  return (
    <div ref={box} className="relative size-full" onPointerEnter={enter} onPointerLeave={leave} onPointerMove={move} data-hover-preview={file.category}>
      {children}
      {active && file.category === 'video' && (
        <>
          <video ref={vid} src={content} muted autoPlay loop playsInline preload="auto" className="absolute inset-0 size-full object-cover bg-black" data-testid="hover-video" />
          <span className="absolute inset-x-0 bottom-0 h-1 bg-black/40 pointer-events-none"><span className="block h-full bg-brand" style={{ width: `${(frac ?? 0) * 100}%`, marginInlineStart: 0 }} /></span>
        </>
      )}
      {active && file.category === 'gif' && <img src={content} alt="" className="absolute inset-0 size-full object-cover" />}
      {active && file.category === 'image' && rect && createPortal(<ImagePopover file={file} rect={rect} />, document.body)}
    </div>
  );
}

function ImagePopover({ file, rect }: { file: ThumbFile; rect: DOMRect }) {
  const W = 360;
  const ratio = file.width && file.height ? file.height / file.width : 0.75;
  const w = Math.min(W, window.innerWidth - 24);
  const h = Math.min(w * ratio, window.innerHeight - 24);
  const ww = h / ratio;
  let left = rect.left + rect.width / 2 - ww / 2;
  left = Math.max(12, Math.min(left, window.innerWidth - ww - 12));
  let top = rect.top - h - 10;
  if (top < 12) top = Math.min(rect.bottom + 10, window.innerHeight - h - 12);
  const big = (file.size_bytes ?? 0) < 12_000_000;
  return (
    <div className="fixed z-[80] rounded-2xl overflow-hidden border border-line bg-panel shadow-2xl shadow-black/40 pointer-events-none anim-in" style={{ left, top, width: ww, height: h }} data-testid="hover-image">
      <img src={big ? `/api/files/${file.id}/content` : `/api/files/${file.id}/thumb`} alt="" className="size-full object-contain bg-black/40" />
    </div>
  );
}
