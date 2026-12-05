/** Shared shapes of Studio project documents (mirror of server/src/lib/studio/types.ts). */

export const SLIDE_W = 1280;
export const SLIDE_H = 720;

export type RepeatMode = 'once' | 'infinite' | 'count';
export type PlaybackTrigger = 'auto' | 'delay' | 'on_click';

export interface SlideElement {
  id: string;
  type: 'text' | 'shape' | 'image' | 'video' | 'audio';
  x: number; y: number; w: number; h: number;
  rotation?: number;
  opacity?: number;
  // text
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  color?: string;
  bold?: boolean; italic?: boolean; underline?: boolean;
  align?: 'left' | 'center' | 'right';
  dir?: 'rtl' | 'ltr' | 'auto';
  bg?: string | null;
  // shape
  shape?: 'rect' | 'roundRect' | 'ellipse' | 'triangle' | 'line' | 'star' | 'arrow';
  fill?: string; stroke?: string; strokeWidth?: number;
  // media
  fileId?: string | null;
  fileName?: string;
  fit?: 'cover' | 'contain';
  // video / audio playback
  playbackTrigger?: PlaybackTrigger;
  delaySec?: number;
  loop?: boolean; // legacy; repeatMode wins
  repeatMode?: RepeatMode;
  repeatCount?: number;
  muted?: boolean;
  volume?: number;
  startTimeSec?: number;
  endTimeSec?: number | null;
  showControls?: boolean;
}

export interface SlideBackground { type: 'color' | 'gradient' | 'image'; color?: string; from?: string; to?: string; angle?: number; fileId?: string | null }

export interface Slide {
  id: string;
  background: SlideBackground;
  transition?: 'none' | 'fade' | 'slide' | 'zoom';
  duration?: number;
  notes?: string;
  elements: SlideElement[];
}

export interface SlidesContent { version: 1; dir?: 'rtl' | 'ltr'; slides: Slide[] }
export interface DocContent { version: 1; html: string; dir?: 'rtl' | 'ltr'; pageSize?: 'A4' | 'Letter' }

/** Normalised repeat settings: how many plays (Infinity for infinite). */
export function playsOf(el: Pick<SlideElement, 'repeatMode' | 'repeatCount' | 'loop'>): number {
  const mode: RepeatMode = el.repeatMode ?? (el.loop ? 'infinite' : 'once');
  if (mode === 'infinite') return Infinity;
  if (mode === 'count') return Math.max(1, Math.min(100, Math.round(Number(el.repeatCount) || 1)));
  return 1;
}
