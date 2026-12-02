import { Play, Pause, SkipBack, SkipForward, Repeat, Repeat1, Shuffle, Volume2, VolumeX, X, Music } from 'lucide-react';
import { usePlayer } from '../context/Player';
import { usePrefs } from '../lib/i18n';
import { formatDuration } from '../lib/format';
import { IconButton } from './ui';

export function AudioPlayerBar() {
  const p = usePlayer();
  const { t } = usePrefs();
  if (!p.current) return null;
  const dur = p.duration || p.current.duration || 0;
  return (
    <div className="fixed z-40 bottom-0 inset-x-0 lg:start-64 glass border-t border-line anim-in">
      <input type="range" min={0} max={dur || 1} step={0.1} value={Math.min(p.time, dur || 1)} onChange={(e) => p.seek(Number(e.target.value))}
        aria-label={t('player.seek')} className="absolute -top-2 inset-x-0 w-full h-4 cursor-pointer" />
      <div className="flex items-center gap-3 px-3 sm:px-6 h-20">
        <div className="size-12 rounded-xl overflow-hidden grad shrink-0 flex items-center justify-center">
          {p.current.cover ? <img src={p.current.cover} alt="" className="size-full object-cover" /> : <Music className="size-5 text-white" />}
        </div>
        <div className="min-w-0 flex-1 sm:flex-none sm:w-60">
          <p className="text-sm font-semibold truncate" dir="auto">{p.current.name}</p>
          <p className="text-xs text-faint tabular-nums" dir="ltr">{formatDuration(p.time)} / {formatDuration(dur)} · {p.index + 1}/{p.queue.length}</p>
        </div>
        <div className="flex items-center gap-1 sm:flex-1 justify-center">
          <IconButton className="hidden sm:inline-flex" label={t('player.shuffle')} active={p.shuffle} onClick={p.toggleShuffle}><Shuffle className="size-4" /></IconButton>
          <IconButton label={t('player.prev')} onClick={p.prev}><SkipBack className="size-5 rtl:-scale-x-100" /></IconButton>
          <button onClick={p.toggle} aria-label={p.playing ? t('player.pause') : t('player.play')} className="size-11 rounded-full grad text-white flex items-center justify-center shadow-lg hover:brightness-110">
            {p.playing ? <Pause className="size-5 fill-white" /> : <Play className="size-5 fill-white ms-0.5" />}
          </button>
          <IconButton label={t('player.next')} onClick={p.next}><SkipForward className="size-5 rtl:-scale-x-100" /></IconButton>
          <IconButton className="hidden sm:inline-flex" label={t('player.loop')} active={p.loop !== 'off'} onClick={p.cycleLoop}>{p.loop === 'one' ? <Repeat1 className="size-4" /> : <Repeat className="size-4" />}</IconButton>
        </div>
        <div className="hidden md:flex items-center gap-2 w-40">
          <IconButton label={p.muted ? t('player.unmute') : t('player.mute')} onClick={() => p.setMuted(!p.muted)}>{p.muted || p.volume === 0 ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}</IconButton>
          <input type="range" min={0} max={1} step={0.01} value={p.muted ? 0 : p.volume} onChange={(e) => { p.setVolume(Number(e.target.value)); p.setMuted(false); }} aria-label={t('player.volume')} className="flex-1" />
        </div>
        <IconButton label={t('common.close')} onClick={p.close}><X className="size-4" /></IconButton>
      </div>
    </div>
  );
}
