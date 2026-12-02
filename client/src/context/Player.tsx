import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { FileItem } from '../lib/types';

export interface Track { id: string; name: string; src: string; cover?: string | null; duration?: number | null }
interface Ctx {
  queue: Track[]; index: number; playing: boolean; current: Track | null; time: number; duration: number;
  volume: number; muted: boolean; loop: 'off' | 'all' | 'one'; shuffle: boolean;
  playQueue: (tracks: Track[], start?: number) => void; toggle: () => void; next: () => void; prev: () => void; seek: (t: number) => void;
  setVolume: (v: number) => void; setMuted: (m: boolean) => void; cycleLoop: () => void; toggleShuffle: () => void; close: () => void;
}
const C = createContext<Ctx>(null as any);

export const trackFromFile = (f: FileItem): Track => ({ id: f.id, name: f.name, src: `/api/files/${f.id}/content`, cover: f.has_thumb ? `/api/files/${f.id}/thumb` : null, duration: f.duration_seconds });

export function PlayerProvider({ children }: { children: ReactNode }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVol] = useState(() => Number(localStorage.getItem('ms_vol') ?? 0.9));
  const [muted, setMuted] = useState(false);
  const [loop, setLoop] = useState<'off' | 'all' | 'one'>('off');
  const [shuffle, setShuffle] = useState(false);
  const current = queue[index] ?? null;

  if (!audio.current && typeof Audio !== 'undefined') { audio.current = new Audio(); audio.current.preload = 'metadata'; }

  const next = useCallback(() => {
    if (!queue.length) return;
    if (shuffle && queue.length > 1) { let n = index; while (n === index) n = Math.floor(Math.random() * queue.length); setIndex(n); return; }
    if (index < queue.length - 1) setIndex(index + 1);
    else if (loop === 'all') setIndex(0);
    else { setPlaying(false); audio.current?.pause(); }
  }, [queue.length, index, shuffle, loop]);

  const prev = useCallback(() => {
    const a = audio.current;
    if (a && a.currentTime > 3) { a.currentTime = 0; return; }
    if (index > 0) setIndex(index - 1); else if (loop === 'all') setIndex(queue.length - 1);
  }, [index, loop, queue.length]);

  useEffect(() => {
    const a = audio.current!;
    const onTime = () => setTime(a.currentTime);
    const onMeta = () => setDuration(a.duration || 0);
    const onEnd = () => { if (loop === 'one') { a.currentTime = 0; a.play(); } else next(); };
    const onPlay = () => setPlaying(true); const onPause = () => setPlaying(false);
    a.addEventListener('timeupdate', onTime); a.addEventListener('loadedmetadata', onMeta); a.addEventListener('ended', onEnd);
    a.addEventListener('play', onPlay); a.addEventListener('pause', onPause);
    return () => { a.removeEventListener('timeupdate', onTime); a.removeEventListener('loadedmetadata', onMeta); a.removeEventListener('ended', onEnd); a.removeEventListener('play', onPlay); a.removeEventListener('pause', onPause); };
  }, [next, loop]);

  useEffect(() => {
    const a = audio.current!;
    if (!current) { a.pause(); a.removeAttribute('src'); return; }
    if (a.getAttribute('src') !== current.src) { a.src = current.src; setTime(0); a.play().catch(() => setPlaying(false)); }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: current.name, artist: 'MYSPACE STUDIO', artwork: current.cover ? [{ src: current.cover }] : [] });
      navigator.mediaSession.setActionHandler('nexttrack', next);
      navigator.mediaSession.setActionHandler('previoustrack', prev);
    }
  }, [current, next, prev]);

  useEffect(() => { const a = audio.current!; a.volume = volume; a.muted = muted; localStorage.setItem('ms_vol', String(volume)); }, [volume, muted]);

  const playQueue = (tracks: Track[], start = 0) => {
    const a = audio.current!;
    setQueue(tracks); setIndex(start);
    if (tracks[start] && a.getAttribute('src') === tracks[start].src) { a.currentTime = 0; a.play(); }
  };
  const toggle = () => { const a = audio.current!; if (!current) return; if (a.paused) a.play(); else a.pause(); };
  const seek = (t: number) => { const a = audio.current!; a.currentTime = t; setTime(t); };
  const cycleLoop = () => setLoop((l) => (l === 'off' ? 'all' : l === 'all' ? 'one' : 'off'));
  const close = () => { audio.current?.pause(); setQueue([]); setIndex(0); };

  return <C.Provider value={{ queue, index, playing, current, time, duration, volume, muted, loop, shuffle, playQueue, toggle, next, prev, seek, setVolume: setVol, setMuted, cycleLoop, toggleShuffle: () => setShuffle((s) => !s), close }}>{children}</C.Provider>;
}
export const usePlayer = () => useContext(C);
