import { useEffect, useRef, useState } from 'react';
import { Film, Music, Play, MousePointerClick, Timer, Repeat } from 'lucide-react';
import { SLIDE_H, SLIDE_W, playsOf, type Slide, type SlideBackground, type SlideElement } from './types';
import { fileSrc, thumbSrc } from './shared';

export type ViewMode = 'edit' | 'thumb' | 'present' | 'export-poster' | 'export-static';

export const bgCss = (bg: SlideBackground): React.CSSProperties =>
  bg.type === 'gradient' ? { background: `linear-gradient(${bg.angle ?? 135}deg, ${bg.from || '#0f172a'}, ${bg.to || '#6366f1'})` }
    : bg.type === 'image' && bg.fileId ? { backgroundColor: bg.color || '#000', backgroundImage: `url(${fileSrc(bg.fileId)})`, backgroundSize: 'cover', backgroundPosition: 'center' }
      : { background: bg.color || '#ffffff' };

export function ShapeSvg({ el }: { el: SlideElement }) {
  const { w, h } = el; const sw = el.strokeWidth || 0; const fill = el.fill || '#6366f1'; const stroke = el.stroke || 'transparent';
  const p = { fill, stroke, strokeWidth: sw, vectorEffect: 'non-scaling-stroke' as const };
  const i = sw / 2;
  let node: React.ReactNode;
  switch (el.shape) {
    case 'ellipse': node = <ellipse cx={w / 2} cy={h / 2} rx={Math.max(0, w / 2 - i)} ry={Math.max(0, h / 2 - i)} {...p} />; break;
    case 'roundRect': node = <rect x={i} y={i} width={Math.max(0, w - sw)} height={Math.max(0, h - sw)} rx={Math.min(w, h) * 0.18} {...p} />; break;
    case 'triangle': node = <polygon points={`${w / 2},${i} ${w - i},${h - i} ${i},${h - i}`} {...p} />; break;
    case 'line': node = <line x1={0} y1={h / 2} x2={w} y2={h / 2} stroke={el.fill || '#6366f1'} strokeWidth={Math.max(2, sw || h)} />; break;
    case 'arrow': node = <polygon points={`0,${h * 0.3} ${w * 0.65},${h * 0.3} ${w * 0.65},0 ${w},${h / 2} ${w * 0.65},${h} ${w * 0.65},${h * 0.7} 0,${h * 0.7}`} {...p} />; break;
    case 'star': {
      const pts: string[] = [];
      for (let k = 0; k < 10; k++) { const r = k % 2 ? 0.4 : 1; const a = -Math.PI / 2 + (k * Math.PI) / 5; pts.push(`${w / 2 + (Math.cos(a) * r * w) / 2},${h / 2 + (Math.sin(a) * r * h) / 2}`); }
      node = <polygon points={pts.join(' ')} {...p} />; break;
    }
    default: node = <rect x={i} y={i} width={Math.max(0, w - sw)} height={Math.max(0, h - sw)} {...p} />;
  }
  return <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ overflow: 'visible', display: 'block' }}>{node}</svg>;
}

export function TextBody({ el }: { el: SlideElement }) {
  return (
    <div dir={el.dir || 'auto'} style={{
      width: '100%', height: '100%', whiteSpace: 'pre-wrap', wordBreak: 'break-word', overflow: 'hidden', padding: 6, boxSizing: 'border-box',
      fontSize: el.fontSize || 32, fontFamily: el.fontFamily || 'Cairo, Inter, Arial, sans-serif', color: el.color || '#fff', lineHeight: 1.35,
      fontWeight: el.bold ? 700 : 400, fontStyle: el.italic ? 'italic' : 'normal', textDecoration: el.underline ? 'underline' : 'none',
      textAlign: el.align || 'center', background: el.bg || 'transparent', borderRadius: el.bg ? 10 : 0,
    }}>{el.text}</div>
  );
}

/** A video/audio element during a presentation: honours auto / delay / on_click and repeat once / infinite / N. */
export function PresentMedia({ el, active, startToken, loopOverride, onClickStart }: { el: SlideElement; active: boolean; startToken: number; loopOverride: boolean; onClickStart: () => void }) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const plays = useRef(0);
  const [started, setStarted] = useState(false);
  const total = loopOverride ? Infinity : playsOf(el);
  const totalRef = useRef(total); totalRef.current = total;
  const start = () => {
    const v = ref.current; if (!v) return;
    plays.current = 1; setStarted(true);
    v.currentTime = el.startTimeSec || 0;
    v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
  };
  useEffect(() => {
    const v = ref.current; if (!v) return;
    v.pause(); setStarted(false); plays.current = 0;
    if (!active) return;
    try { v.currentTime = el.startTimeSec || 0; } catch { /* metadata not loaded */ }
    const trig = el.playbackTrigger || 'auto';
    if (trig === 'auto') start();
    if (trig === 'delay') { const tm = setTimeout(start, (el.delaySec || 0) * 1000); return () => clearTimeout(tm); }
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (active && startToken > 0) start(); }, [startToken]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const v = ref.current; if (v) { v.muted = !!el.muted; v.volume = Math.max(0, Math.min(1, el.volume ?? 1)); } }, [el.muted, el.volume]);
  const onEnd = () => {
    const v = ref.current; if (!v) return;
    if (plays.current < totalRef.current) { plays.current += 1; v.currentTime = el.startTimeSec || 0; v.play().catch(() => {}); }
    else v.pause();
  };
  const onTime = () => { const v = ref.current; if (v && el.endTimeSec && v.currentTime >= el.endTimeSec) onEnd(); };
  const click = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = ref.current; if (!v) return;
    if (!started) { start(); onClickStart(); } else if (v.paused) v.play().catch(() => {}); else v.pause();
  };
  const common = { ref, src: el.fileId ? fileSrc(el.fileId) : undefined, preload: 'auto' as const, playsInline: true, onEnded: onEnd, onTimeUpdate: onTime, 'data-media-id': el.id, 'data-started': started ? '1' : '0' };
  if (el.type === 'audio') {
    return (
      <button onClick={click} className="size-full flex items-center justify-center rounded-2xl bg-black/30 text-white" aria-label={el.fileName || 'audio'}>
        <audio {...common} />
        {started ? <Music className="size-1/2 animate-pulse" /> : <Play className="size-1/2" />}
      </button>
    );
  }
  return (
    <div className="relative size-full" onClick={click}>
      <video {...common} poster={el.fileId ? thumbSrc(el.fileId) : undefined} style={{ width: '100%', height: '100%', objectFit: el.fit || 'contain', background: '#000', borderRadius: 8 }} />
      {!started && (el.playbackTrigger === 'on_click') && (
        <span className="absolute inset-0 flex items-center justify-center pointer-events-none"><span className="rounded-full bg-black/55 p-[6%] backdrop-blur"><Play className="size-16 text-white fill-white" /></span></span>
      )}
    </div>
  );
}

function MediaPlaceholder({ el, mode }: { el: SlideElement; mode: ViewMode }) {
  if (el.type === 'audio') {
    if (mode.startsWith('export')) return null;
    return <div className="size-full flex flex-col items-center justify-center rounded-2xl bg-black/35 text-white gap-1"><Music className="size-1/3" /><span className="text-[14px] truncate max-w-full px-2">{el.fileName}</span></div>;
  }
  if (mode === 'export-static') return null;
  return (
    <div className="relative size-full" style={{ background: '#000', borderRadius: 8, overflow: 'hidden' }}>
      {el.fileId && <img src={thumbSrc(el.fileId)} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: el.fit || 'contain' }} />}
      {mode !== 'export-poster' && (
        <span className="absolute top-2 start-2 flex gap-1.5 text-white text-[18px] font-semibold">
          <span className="rounded-lg bg-black/60 px-2 py-1 flex items-center gap-1"><Film className="size-5" /></span>
          {el.playbackTrigger === 'on_click' && <span className="rounded-lg bg-black/60 px-2 py-1 flex items-center"><MousePointerClick className="size-5" /></span>}
          {el.playbackTrigger === 'delay' && <span className="rounded-lg bg-black/60 px-2 py-1 flex items-center gap-1"><Timer className="size-5" />{el.delaySec}s</span>}
          {(el.repeatMode === 'infinite' || el.repeatMode === 'count') && <span className="rounded-lg bg-black/60 px-2 py-1 flex items-center gap-1"><Repeat className="size-5" />{el.repeatMode === 'count' ? `×${el.repeatCount}` : '∞'}</span>}
        </span>
      )}
    </div>
  );
}

export function ElementBody({ el, mode, present }: { el: SlideElement; mode: ViewMode; present?: { active: boolean; token: number; loop: boolean; onClickStart: () => void } }) {
  if (el.type === 'text') return <TextBody el={el} />;
  if (el.type === 'shape') return <ShapeSvg el={el} />;
  if (el.type === 'image') return el.fileId ? <img src={fileSrc(el.fileId)} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: el.fit || 'contain', display: 'block' }} /> : null;
  if (mode === 'present' && present) return <PresentMedia el={el} active={present.active} startToken={present.token} loopOverride={present.loop} onClickStart={present.onClickStart} />;
  return <MediaPlaceholder el={el} mode={mode} />;
}

export const elStyle = (el: SlideElement): React.CSSProperties => ({ position: 'absolute', left: el.x, top: el.y, width: el.w, height: el.h, transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined, opacity: el.opacity ?? 1 });

/** Static rendering of a slide at a given display width (thumbnails, export). */
export function SlideStatic({ slide, width, mode, exportId }: { slide: Slide; width: number; mode: ViewMode; exportId?: number }) {
  const s = width / SLIDE_W;
  return (
    <div dir="ltr" style={{ width, height: SLIDE_H * s, overflow: 'hidden', position: 'relative' }} data-export-slide={exportId}>
      <div dir="ltr" style={{ width: SLIDE_W, height: SLIDE_H, transform: s === 1 ? undefined : `scale(${s})`, transformOrigin: '0 0', position: 'relative', ...bgCss(slide.background) }}>
        {slide.elements.map((el) => <div key={el.id} style={elStyle(el)}><ElementBody el={el} mode={mode} /></div>)}
      </div>
    </div>
  );
}
