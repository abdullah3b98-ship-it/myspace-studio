import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ChevronLeft, ChevronRight, Repeat, StickyNote, Timer, Maximize, Minimize } from 'lucide-react';
import { SLIDE_H, SLIDE_W, type Slide } from './types';
import { bgCss, elStyle, ElementBody } from './SlideView';
import { usePrefs } from '../lib/i18n';
import { cx } from '../components/ui';

/**
 * Full-screen presenter. Click / Space / → advances; if the slide has on-click media that hasn't started,
 * the click starts it first (like PowerPoint). One-click loop toggle makes the current media repeat forever.
 */
export function Presenter({ slides, start, onClose }: { slides: Slide[]; start: number; onClose: () => void }) {
  const { t, dir } = usePrefs();
  const [i, setI] = useState(start);
  const [tokens, setTokens] = useState<Record<string, number>>({});
  const [started, setStarted] = useState<Set<string>>(new Set());
  const [loop, setLoop] = useState(false);
  const [notes, setNotes] = useState(false);
  const [auto, setAuto] = useState(false);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [chrome, setChrome] = useState(true);
  const [fs, setFs] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<number | undefined>(undefined);
  const slide = slides[i];

  useEffect(() => { const r = () => setSize({ w: window.innerWidth, h: window.innerHeight }); window.addEventListener('resize', r); return () => window.removeEventListener('resize', r); }, []);
  useEffect(() => { root.current?.requestFullscreen?.().then(() => setFs(true)).catch(() => {}); const f = () => setFs(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => { document.removeEventListener('fullscreenchange', f); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); }; }, []);
  useEffect(() => { setStarted(new Set()); setTokens({}); }, [i]);

  const pending = useMemo(() => slide.elements.filter((e) => (e.type === 'video' || e.type === 'audio') && e.playbackTrigger === 'on_click' && !started.has(e.id)), [slide, started]);
  const go = useCallback((n: number) => setI((x) => Math.max(0, Math.min(slides.length - 1, x + n))), [slides.length]);
  const advance = useCallback(() => {
    if (pending.length) { const el = pending[0]; setTokens((tk) => ({ ...tk, [el.id]: (tk[el.id] ?? 0) + 1 })); setStarted((s) => new Set(s).add(el.id)); return; }
    if (i < slides.length - 1) go(1);
  }, [pending, i, slides.length, go]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const fwd = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight'; const back = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
      if (e.key === 'Escape') onClose();
      else if (e.key === fwd || e.key === ' ' || e.key === 'PageDown' || e.key === 'Enter') { e.preventDefault(); advance(); }
      else if (e.key === back || e.key === 'PageUp' || e.key === 'Backspace') { e.preventDefault(); go(-1); }
      else if (e.key === 'Home') setI(0); else if (e.key === 'End') setI(slides.length - 1);
      else if (e.key.toLowerCase() === 'l') setLoop((v) => !v);
      else if (e.key.toLowerCase() === 'n') setNotes((v) => !v);
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [advance, go, onClose, dir, slides.length]);
  useEffect(() => {
    if (!auto || pending.length) return;
    const tm = setTimeout(() => { if (i < slides.length - 1) go(1); else setAuto(false); }, Math.max(1, slide.duration || 5) * 1000);
    return () => clearTimeout(tm);
  }, [auto, i, pending.length, slide.duration, slides.length, go]);
  const poke = () => { setChrome(true); window.clearTimeout(hideTimer.current); hideTimer.current = window.setTimeout(() => setChrome(false), 2500); };
  useEffect(() => { poke(); return () => window.clearTimeout(hideTimer.current); }, []);

  const avail = { w: size.w, h: size.h - (notes ? 140 : 0) };
  const scale = Math.min(avail.w / SLIDE_W, avail.h / SLIDE_H);
  const anim = slide.transition === 'fade' ? 'tr-fade' : slide.transition === 'slide' ? (dir === 'rtl' ? 'tr-slide-rtl' : 'tr-slide') : slide.transition === 'zoom' ? 'tr-zoom' : '';
  const Prev = dir === 'rtl' ? ChevronRight : ChevronLeft; const Next = dir === 'rtl' ? ChevronLeft : ChevronRight;

  return createPortal(
    <div ref={root} className={cx('fixed inset-0 z-[100] bg-black flex flex-col select-none', !chrome && 'cursor-none')} onMouseMove={poke} data-testid="presenter">
      <div className="flex-1 flex items-center justify-center overflow-hidden" onClick={advance}>
        <div dir="ltr" style={{ width: SLIDE_W * scale, height: SLIDE_H * scale }} className="relative">
          <div key={slide.id} dir="ltr" style={{ width: SLIDE_W, height: SLIDE_H, transform: `scale(${scale})`, transformOrigin: '0 0', position: 'relative', overflow: 'hidden', ...bgCss(slide.background) }}>
            <div className={cx('absolute inset-0', anim)}>
              {slide.elements.map((el) => (
                <div key={el.id} style={elStyle(el)}>
                  <ElementBody el={el} mode="present" present={{ active: true, token: tokens[el.id] ?? 0, loop, onClickStart: () => setStarted((s) => new Set(s).add(el.id)) }} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      {notes && <div className="h-[140px] shrink-0 overflow-y-auto bg-neutral-900 text-white/90 px-6 py-3 text-base whitespace-pre-wrap" dir="auto">{slide.notes || <span className="text-white/40">{t('slides.noNotes')}</span>}</div>}
      <div className={cx('absolute bottom-4 inset-x-0 flex justify-center transition-opacity', chrome ? 'opacity-100' : 'opacity-0 pointer-events-none')} style={{ bottom: notes ? 156 : 16 }}>
        <div className="flex items-center gap-1 rounded-2xl bg-neutral-900/90 backdrop-blur border border-white/10 px-2 py-1.5 text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
          <PBtn label={t('slides.prev')} onClick={() => go(-1)} disabled={i === 0}><Prev className="size-5" /></PBtn>
          <span className="text-sm font-semibold tabular-nums px-2" dir="ltr" data-testid="presenter-counter">{i + 1} / {slides.length}</span>
          <PBtn label={t('slides.next')} onClick={advance} disabled={i === slides.length - 1 && !pending.length}><Next className="size-5" /></PBtn>
          <span className="mx-1 h-6 border-s border-white/15" />
          <PBtn label={t('loop.toggle')} onClick={() => setLoop((v) => !v)} active={loop} testid="presenter-loop"><Repeat className="size-5" /></PBtn>
          <PBtn label={t('slides.autoAdvance')} onClick={() => setAuto((v) => !v)} active={auto}><Timer className="size-5" /></PBtn>
          <PBtn label={t('slides.notes')} onClick={() => setNotes((v) => !v)} active={notes}><StickyNote className="size-5" /></PBtn>
          <PBtn label={fs ? t('viewer.exitFullscreen') : t('viewer.fullscreen')} onClick={() => { (fs ? document.exitFullscreen() : root.current?.requestFullscreen())?.catch(() => {}); }}>{fs ? <Minimize className="size-5" /> : <Maximize className="size-5" />}</PBtn>
          <PBtn label={t('slides.exitPresent')} onClick={onClose}><X className="size-5" /></PBtn>
        </div>
      </div>
      {pending.length > 0 && chrome && <div className="absolute top-4 inset-x-0 text-center pointer-events-none"><span className="rounded-full bg-black/60 text-white/90 text-sm px-3 py-1">{t('slides.clickToPlay')}</span></div>}
    </div>,
    document.body,
  );
}

function PBtn({ label, onClick, children, active, disabled, testid }: { label: string; onClick: () => void; children: React.ReactNode; active?: boolean; disabled?: boolean; testid?: string }) {
  return <button onClick={onClick} disabled={disabled} title={label} aria-label={label} aria-pressed={active} data-testid={testid} className={cx('size-10 rounded-xl flex items-center justify-center transition disabled:opacity-30', active ? 'bg-brand text-white' : 'hover:bg-white/10')}>{children}</button>;
}
