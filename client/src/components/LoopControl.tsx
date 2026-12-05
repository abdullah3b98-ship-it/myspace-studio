import { useEffect, useRef } from 'react';
import { Repeat, Repeat1, ChevronDown } from 'lucide-react';
import { Menu, cx } from './ui';
import { usePrefs } from '../lib/i18n';

export type RepeatMode = 'once' | 'infinite' | 'count';
export interface RepeatState { mode: RepeatMode; count: number }

/** Applies a repeat policy to a media element: once, infinite (native loop) or N plays. Returns a reset function. */
export function useRepeat(ref: React.RefObject<HTMLMediaElement | null>, state: RepeatState, onFinished?: () => void) {
  const played = useRef(1);
  const fin = useRef(onFinished);
  fin.current = onFinished;
  useEffect(() => {
    const el = ref.current; if (!el) return;
    el.loop = state.mode === 'infinite';
    const onEnded = () => {
      if (state.mode === 'count' && played.current < state.count) { played.current += 1; el.currentTime = 0; el.play().catch(() => {}); }
      else { played.current = 1; fin.current?.(); }
    };
    el.addEventListener('ended', onEnded);
    return () => { el.removeEventListener('ended', onEnded); };
  }, [ref, state.mode, state.count]);
  return () => { played.current = 1; };
}

/** One-click loop toggle (once ⇄ infinite) plus a menu for "repeat N times". */
export function LoopControl({ value, onChange, dark, className }: { value: RepeatState; onChange: (v: RepeatState) => void; dark?: boolean; className?: string }) {
  const { t } = usePrefs();
  const on = value.mode !== 'once';
  const label = value.mode === 'infinite' ? t('loop.infinite') : value.mode === 'count' ? t('loop.times', { n: value.count }) : t('loop.once');
  const base = dark ? 'bg-black/60 backdrop-blur text-white hover:bg-black/75' : 'bg-elevated text-fg hover:bg-line';
  return (
    <div className={cx('inline-flex items-stretch rounded-xl overflow-hidden', className)} data-testid="loop-control">
      <button type="button" onClick={() => onChange(on ? { ...value, mode: 'once' } : { ...value, mode: 'infinite' })} aria-pressed={on} title={t('loop.toggle')} aria-label={t('loop.toggle')}
        className={cx('h-9 px-3 flex items-center gap-1.5 text-xs font-semibold transition', base, on && (dark ? '!bg-brand/80' : '!bg-brand/20 text-brand'))}>
        {value.mode === 'count' ? <Repeat1 className="size-4" /> : <Repeat className="size-4" />}<span className="hidden sm:inline">{label}</span>
      </button>
      <Menu trigger={(open) => <button type="button" onClick={open} aria-label={t('loop.options')} className={cx('h-9 px-1.5 border-s border-white/10', base)}><ChevronDown className="size-3.5" /></button>}
        items={[
          { label: t('loop.once'), onClick: () => onChange({ ...value, mode: 'once' }) },
          { label: t('loop.infinite'), onClick: () => onChange({ ...value, mode: 'infinite' }) },
          ...[2, 3, 5, 10].map((n) => ({ label: t('loop.times', { n }), onClick: () => onChange({ mode: 'count' as const, count: n }) })),
        ]} />
    </div>
  );
}
