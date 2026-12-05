import { useEffect, useRef, useState } from 'react';
import {
  Clapperboard, Film, Scissors, Gauge, RotateCw, FlipHorizontal2, FlipVertical2, Volume2, VolumeX, Type, Music, Plus, X, Stamp, Wand2, Download, FolderCheck, Repeat, Trash2, ListVideo, SunMedium,
} from 'lucide-react';
import { PageHeader } from '../components/Layout';
import { Badge, Button, Input, Progress, Segmented, Select, Toggle, IconButton, cx } from '../components/ui';
import { LoopControl, useRepeat, type RepeatState } from '../components/LoopControl';
import { api } from '../lib/api';
import { usePrefs } from '../lib/i18n';
import { useToast } from '../context/Toast';
import { useJobs } from '../context/Jobs';
import { useDownloads } from '../context/Downloads';
import { formatBytes, formatDuration } from '../lib/format';
import { MediaPicker, fileSrc, thumbSrc, uid } from './shared';
import type { FileItem } from '../lib/types';

interface TextO { id: string; text: string; x: 'left' | 'center' | 'right'; y: 'top' | 'middle' | 'bottom'; color: string; size: number; start: number; end: number | null; box: boolean; opacity: number }
const E0 = { trimStart: 0, trimEnd: null as number | null, speed: 1, rotate: 0, flipH: false, flipV: false, volume: 1, mute: false, fadeIn: 0, fadeOut: 0, brightness: 0, contrast: 1, saturation: 1, grayscale: false, sepia: false, blur: 0, musicVolume: 0.8, musicLoop: true, watermarkPosition: 'br', watermarkOpacity: 0.8, watermarkScale: 0.18, format: 'mp4', quality: 80, maxHeight: '' as string | number, repeatCount: 1 };

export function VideoStudio() {
  const { t } = usePrefs();
  const toast = useToast();
  const { jobs, track, cancel } = useJobs();
  const dl = useDownloads();
  const [main, setMain] = useState<FileItem | null>(null);
  const [o, setO] = useState({ ...E0 });
  const [texts, setTexts] = useState<TextO[]>([]);
  const [music, setMusic] = useState<FileItem | null>(null);
  const [appends, setAppends] = useState<FileItem[]>([]);
  const [wm, setWm] = useState<FileItem | null>(null);
  const [name, setName] = useState('');
  const [save, setSave] = useState(true);
  const [picker, setPicker] = useState<null | 'main' | 'music' | 'append' | 'wm'>(null);
  const [tab, setTab] = useState<'cut' | 'look' | 'text' | 'audio' | 'output'>('cut');
  const [busy, setBusy] = useState(false);
  const [time, setTime] = useState(0);
  const [repeat, setRepeat] = useState<RepeatState>({ mode: 'once', count: 3 });
  const vid = useRef<HTMLVideoElement>(null);
  const [ph, setPh] = useState(400);
  const ro = useRef<ResizeObserver | null>(null);
  const boxRef = (el: HTMLDivElement | null) => { ro.current?.disconnect(); if (el) { ro.current = new ResizeObserver(() => setPh(el.clientHeight)); ro.current.observe(el); } };
  const resetRepeat = useRepeat(vid, repeat);
  const set = (p: Partial<typeof E0>) => setO((x) => ({ ...x, ...p }));
  const dur = main?.duration_seconds || 0;
  const end = o.trimEnd ?? dur;

  useEffect(() => { if (vid.current) vid.current.playbackRate = o.speed; }, [o.speed, main]);
  useEffect(() => { if (vid.current) { vid.current.volume = Math.min(1, o.volume); vid.current.muted = o.mute; } }, [o.volume, o.mute, main]);
  const onTime = () => { const v = vid.current; if (!v) return; setTime(v.currentTime); if (o.trimEnd != null && v.currentTime >= o.trimEnd) { if (repeat.mode === 'infinite') v.currentTime = o.trimStart; else v.pause(); } if (v.currentTime < o.trimStart - 0.2) v.currentTime = o.trimStart; };

  const css = `brightness(${1 + o.brightness}) contrast(${o.contrast}) saturate(${o.saturation}) ${o.grayscale ? 'grayscale(1)' : ''} ${o.sepia ? 'sepia(1)' : ''} blur(${o.blur / 2}px)`;
  const transform = `rotate(${o.rotate}deg) scale(${o.flipH ? -1 : 1}, ${o.flipV ? -1 : 1})`;
  const myJobs = jobs.filter((j) => j.job_type === 'video_edit').slice(0, 6);

  const render = async () => {
    if (!main) return;
    setBusy(true);
    try {
      await api('POST', '/api/studio/video/render', {
        ...o, maxHeight: o.maxHeight ? +o.maxHeight : null, fileId: main.id, name: name || undefined,
        texts: texts.map(({ id: _i, ...x }) => x), musicFileId: music?.id ?? null, appendFileIds: appends.map((f) => f.id), watermarkFileId: wm?.id ?? null, saveToFiles: save,
      });
      track(); toast(t('vid.started'), 'success');
    } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  if (!main) {
    return (
      <div>
        <PageHeader title={t('nav.videoStudio')} desc={t('vid.desc')} icon={<Clapperboard className="size-5" />} />
        <button onClick={() => setPicker('main')} className="w-full rounded-2xl border-2 border-dashed border-line bg-card p-10 flex flex-col items-center text-center hover:border-brand/50 transition" data-testid="vid-open">
          <Film className="size-10 text-violet-400 mb-3" /><h3 className="font-bold text-lg">{t('vid.pick')}</h3><p className="text-sm text-muted max-w-md">{t('vid.pickDesc')}</p>
        </button>
        <JobsList jobs={myJobs} onCancel={cancel} onDownload={(j) => dl.start({ name: j.output_name || 'video.mp4', url: `/api/jobs/${j.id}/output`, size: j.output_size_bytes ?? undefined, kind: 'export' })} />
        <MediaPicker open={picker === 'main'} onClose={() => setPicker(null)} categories={['video']} onPick={(fs) => { setMain(fs[0]); setO({ ...E0 }); setTexts([]); setName(`${fs[0].name.replace(/\.[^.]+$/, '')} (edited)`); }} />
      </div>
    );
  }

  const pos = (x: TextO) => ({
    left: x.x === 'left' ? '4%' : x.x === 'right' ? undefined : '50%', right: x.x === 'right' ? '4%' : undefined,
    top: x.y === 'top' ? '5%' : x.y === 'middle' ? '50%' : undefined, bottom: x.y === 'bottom' ? '6%' : undefined,
    transform: `translate(${x.x === 'center' ? '-50%' : '0'}, ${x.y === 'middle' ? '-50%' : '0'})`,
  });
  const vh = main.height || 720;

  return (
    <div>
      <PageHeader title={t('nav.videoStudio')} desc={main.name} icon={<Clapperboard className="size-5" />}
        actions={<><Button variant="ghost" icon={<Film className="size-4" />} onClick={() => setPicker('main')}>{t('vid.change')}</Button><Button variant="primary" loading={busy} icon={<Wand2 className="size-4" />} onClick={render} data-testid="vid-render">{t('vid.render')}</Button></>} />
      <div className="grid lg:grid-cols-[1fr_380px] gap-5">
        <div>
          <div ref={boxRef} className="relative rounded-2xl overflow-hidden bg-black aspect-video flex items-center justify-center" data-testid="vid-preview">
            <video ref={vid} src={fileSrc(main.id)} poster={thumbSrc(main.id)} controls playsInline className="max-w-full max-h-full" style={{ filter: css, transform }}
              onTimeUpdate={onTime} onPlay={resetRepeat} onLoadedMetadata={(e) => { (e.target as HTMLVideoElement).currentTime = o.trimStart; }} />
            {texts.filter((x) => time >= x.start && (x.end == null || time <= x.end)).map((x) => (
              <span key={x.id} className="absolute pointer-events-none font-bold whitespace-pre-wrap text-center" dir="auto"
                style={{ ...pos(x), color: x.color, opacity: x.opacity, fontSize: Math.max(8, (x.size / vh) * ph), background: x.box ? 'rgba(0,0,0,.5)' : undefined, padding: x.box ? '0.15em 0.4em' : undefined, borderRadius: 6, textShadow: x.box ? undefined : '0 2px 6px #000' }}>{x.text}</span>
            ))}
            {wm && <img src={thumbSrc(wm.id)} alt="" className="absolute pointer-events-none" style={{ width: `${o.watermarkScale * 100}%`, opacity: o.watermarkOpacity, [o.watermarkPosition.includes('t') ? 'top' : 'bottom']: '3%', [o.watermarkPosition.includes('l') ? 'left' : 'right']: '3%' }} />}
            <div className="absolute top-3 start-3"><LoopControl dark value={repeat} onChange={setRepeat} /></div>
          </div>
          <p className="text-xs text-faint mt-2">{t('vid.previewNote')}</p>
          {/* timeline */}
          <div className="mt-4 rounded-2xl border border-line bg-card p-4">
            <div className="flex items-center justify-between text-xs text-muted mb-2" dir="ltr"><span>{formatDuration(o.trimStart)}</span><span className="font-semibold text-fg">{t('vid.length')}: {formatDuration(Math.max(0, end - o.trimStart) / o.speed)}</span><span>{formatDuration(end)}</span></div>
            <div className="relative h-10" dir="ltr">
              <div className="absolute inset-y-3 inset-x-0 rounded-full bg-elevated" />
              <div className="absolute inset-y-3 rounded-full bg-brand/50" style={{ left: `${dur ? (o.trimStart / dur) * 100 : 0}%`, right: `${dur ? 100 - (end / dur) * 100 : 0}%` }} />
              <div className="absolute inset-y-1 w-0.5 bg-white" style={{ left: `${dur ? (time / dur) * 100 : 0}%` }} />
              <input type="range" min={0} max={dur || 1} step={0.1} value={o.trimStart} onChange={(e) => set({ trimStart: Math.min(+e.target.value, end - 0.5) })} className="range-thumb absolute inset-0 w-full" aria-label={t('vid.trimStart')} />
              <input type="range" min={0} max={dur || 1} step={0.1} value={end} onChange={(e) => set({ trimEnd: Math.max(+e.target.value, o.trimStart + 0.5) })} className="range-thumb absolute inset-0 w-full" aria-label={t('vid.trimEnd')} />
            </div>
            <div className="flex flex-wrap gap-2 mt-2">
              <Button size="sm" variant="outline" icon={<Scissors className="size-4" />} onClick={() => set({ trimStart: Math.min(time, end - 0.5) })}>{t('vid.setStart')}</Button>
              <Button size="sm" variant="outline" icon={<Scissors className="size-4" />} onClick={() => set({ trimEnd: Math.max(time, o.trimStart + 0.5) })}>{t('vid.setEnd')}</Button>
              <Button size="sm" variant="ghost" onClick={() => set({ trimStart: 0, trimEnd: null })}>{t('vid.resetTrim')}</Button>
            </div>
          </div>
          <JobsList jobs={myJobs} onCancel={cancel} onDownload={(j) => dl.start({ name: j.output_name || 'video.mp4', url: `/api/jobs/${j.id}/output`, size: j.output_size_bytes ?? undefined, kind: 'export' })} />
        </div>

        <aside className="rounded-2xl border border-line bg-card p-4 space-y-4 h-fit">
          <div className="overflow-x-auto"><Segmented value={tab} onChange={setTab} options={[
            { value: 'cut', label: <Scissors className="size-4" />, title: t('vid.tab.cut') }, { value: 'look', label: <SunMedium className="size-4" />, title: t('vid.tab.look') },
            { value: 'text', label: <Type className="size-4" />, title: t('vid.tab.text') }, { value: 'audio', label: <Music className="size-4" />, title: t('vid.tab.audio') }, { value: 'output', label: <Download className="size-4" />, title: t('vid.tab.output') },
          ]} /></div>
          <h3 className="font-bold text-sm">{t(`vid.tab.${tab}`)}</h3>
          {tab === 'cut' && (
            <div className="space-y-4">
              <Range label={<><Gauge className="size-4" />{t('vid.speed')}</>} value={o.speed} min={0.25} max={4} step={0.25} unit="×" onChange={(v) => set({ speed: v })} />
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="outline" icon={<RotateCw className="size-4" />} onClick={() => set({ rotate: (o.rotate + 90) % 360 })}>{t('vid.rotate')} {o.rotate}°</Button>
                <IconButton label={t('img.flipH')} active={o.flipH} onClick={() => set({ flipH: !o.flipH })}><FlipHorizontal2 className="size-4" /></IconButton>
                <IconButton label={t('img.flipV')} active={o.flipV} onClick={() => set({ flipV: !o.flipV })}><FlipVertical2 className="size-4" /></IconButton>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5"><span className="text-sm font-medium flex items-center gap-1.5"><ListVideo className="size-4" />{t('vid.append')}</span><Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setPicker('append')}>{t('common.add')}</Button></div>
                {appends.length === 0 ? <p className="text-xs text-faint">{t('vid.appendHint')}</p> : appends.map((f, i) => (
                  <div key={`${f.id}-${i}`} className="flex items-center gap-2 text-sm py-1"><span className="text-faint w-5">{i + 2}.</span><span className="flex-1 truncate" dir="auto">{f.name}</span><IconButton label={t('common.delete')} onClick={() => setAppends(appends.filter((_, k) => k !== i))} className="size-7"><X className="size-3.5" /></IconButton></div>
                ))}
              </div>
            </div>
          )}
          {tab === 'look' && (
            <div className="space-y-4">
              <Range label={t('img.f.brightness')} value={o.brightness} min={-0.5} max={0.5} step={0.05} onChange={(v) => set({ brightness: v })} />
              <Range label={t('img.f.contrast')} value={o.contrast} min={0.3} max={2} step={0.05} onChange={(v) => set({ contrast: v })} />
              <Range label={t('img.f.saturate')} value={o.saturation} min={0} max={3} step={0.05} onChange={(v) => set({ saturation: v })} />
              <Range label={t('img.f.blur')} value={o.blur} min={0} max={20} step={1} onChange={(v) => set({ blur: v })} />
              <Toggle checked={o.grayscale} onChange={(v) => set({ grayscale: v, sepia: v ? false : o.sepia })} label={t('img.preset.f.bw')} />
              <Toggle checked={o.sepia} onChange={(v) => set({ sepia: v, grayscale: v ? false : o.grayscale })} label={t('img.f.sepia')} />
              <Range label={t('vid.fadeIn')} value={o.fadeIn} min={0} max={10} step={0.5} unit="s" onChange={(v) => set({ fadeIn: v })} />
              <Range label={t('vid.fadeOut')} value={o.fadeOut} min={0} max={10} step={0.5} unit="s" onChange={(v) => set({ fadeOut: v })} />
              <div>
                <div className="flex items-center justify-between mb-1.5"><span className="text-sm font-medium flex items-center gap-1.5"><Stamp className="size-4" />{t('vid.watermark')}</span>{wm ? <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={() => setWm(null)}>{t('common.delete')}</Button> : <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setPicker('wm')}>{t('common.add')}</Button>}</div>
                {wm && (
                  <div className="space-y-3">
                    <p className="text-xs text-faint truncate" dir="auto">{wm.name}</p>
                    <Select className="w-full" value={o.watermarkPosition} onChange={(e) => set({ watermarkPosition: e.target.value })} aria-label={t('vid.position')}>{['tl', 'tr', 'bl', 'br'].map((p) => <option key={p} value={p}>{t(`vid.pos.${p}`)}</option>)}</Select>
                    <Range label={t('slides.opacity')} value={o.watermarkOpacity} min={0.05} max={1} step={0.05} onChange={(v) => set({ watermarkOpacity: v })} />
                    <Range label={t('vid.wmSize')} value={o.watermarkScale} min={0.03} max={0.8} step={0.01} onChange={(v) => set({ watermarkScale: v })} />
                  </div>
                )}
              </div>
            </div>
          )}
          {tab === 'text' && (
            <div className="space-y-3">
              {texts.map((x) => (
                <div key={x.id} className="rounded-xl border border-line p-3 space-y-2">
                  <div className="flex gap-2"><Input value={x.text} onChange={(e) => setTexts(texts.map((y) => (y.id === x.id ? { ...y, text: e.target.value } : y)))} dir="auto" className="flex-1" aria-label={t('slides.text')} data-testid="vid-text" /><IconButton label={t('common.delete')} onClick={() => setTexts(texts.filter((y) => y.id !== x.id))}><Trash2 className="size-4" /></IconButton></div>
                  <div className="grid grid-cols-2 gap-2">
                    <Select value={x.x} onChange={(e) => setTexts(texts.map((y) => (y.id === x.id ? { ...y, x: e.target.value as any } : y)))} aria-label="x">{['left', 'center', 'right'].map((p) => <option key={p} value={p}>{t(`vid.x.${p}`)}</option>)}</Select>
                    <Select value={x.y} onChange={(e) => setTexts(texts.map((y) => (y.id === x.id ? { ...y, y: e.target.value as any } : y)))} aria-label="y">{['top', 'middle', 'bottom'].map((p) => <option key={p} value={p}>{t(`vid.y.${p}`)}</option>)}</Select>
                    <Input type="number" label={t('docs.fontSize')} value={x.size} onChange={(e) => setTexts(texts.map((y) => (y.id === x.id ? { ...y, size: +e.target.value || 48 } : y)))} dir="ltr" />
                    <label className="block"><span className="block text-sm font-medium mb-1.5">{t('slides.color')}</span><input type="color" value={x.color} onChange={(e) => setTexts(texts.map((y) => (y.id === x.id ? { ...y, color: e.target.value } : y)))} className="h-10 w-full rounded-xl border border-line" /></label>
                    <Input type="number" label={t('vid.from')} value={x.start} step={0.5} onChange={(e) => setTexts(texts.map((y) => (y.id === x.id ? { ...y, start: +e.target.value || 0 } : y)))} dir="ltr" />
                    <Input type="number" label={t('vid.to')} value={x.end ?? ''} placeholder={t('slides.toEnd')} step={0.5} onChange={(e) => setTexts(texts.map((y) => (y.id === x.id ? { ...y, end: e.target.value === '' ? null : +e.target.value } : y)))} dir="ltr" />
                  </div>
                  <Toggle checked={x.box} onChange={(v) => setTexts(texts.map((y) => (y.id === x.id ? { ...y, box: v } : y)))} label={t('vid.textBox')} />
                </div>
              ))}
              <Button size="sm" variant="outline" icon={<Plus className="size-4" />} onClick={() => setTexts([...texts, { id: uid(), text: t('img.yourText'), x: 'center', y: 'bottom', color: '#ffffff', size: Math.round(vh / 14), start: Math.floor(time), end: null, box: true, opacity: 1 }])} data-testid="vid-add-text">{t('vid.addText')}</Button>
            </div>
          )}
          {tab === 'audio' && (
            <div className="space-y-4">
              <Toggle checked={o.mute} onChange={(v) => set({ mute: v })} label={<span className="flex items-center gap-1.5">{o.mute ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}{t('slides.muted')}</span> as any} />
              {!o.mute && <Range label={t('slides.volume')} value={o.volume} min={0} max={3} step={0.05} unit="×" onChange={(v) => set({ volume: v })} />}
              <div>
                <div className="flex items-center justify-between mb-1.5"><span className="text-sm font-medium flex items-center gap-1.5"><Music className="size-4" />{t('vid.music')}</span>{music ? <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={() => setMusic(null)}>{t('common.delete')}</Button> : <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setPicker('music')}>{t('common.add')}</Button>}</div>
                {music && <div className="space-y-3"><p className="text-xs text-faint truncate" dir="auto">{music.name}</p><Range label={t('vid.musicVolume')} value={o.musicVolume} min={0} max={3} step={0.05} unit="×" onChange={(v) => set({ musicVolume: v })} /><Toggle checked={o.musicLoop} onChange={(v) => set({ musicLoop: v })} label={t('vid.musicLoop')} /></div>}
              </div>
            </div>
          )}
          {tab === 'output' && (
            <div className="space-y-4">
              <Input label={t('common.name')} value={name} onChange={(e) => setName(e.target.value)} dir="auto" />
              <div className="grid grid-cols-2 gap-2">
                <Select label={t('export.format')} value={o.format} onChange={(e) => set({ format: e.target.value })}><option value="mp4">MP4</option><option value="webm">WebM</option></Select>
                <Select label={t('export.resolution')} value={String(o.maxHeight)} onChange={(e) => set({ maxHeight: e.target.value })}>
                  <option value="">{t('export.keepRes')}</option>{[2160, 1440, 1080, 720, 480, 360].filter((h) => h < vh).map((h) => <option key={h} value={h}>{h}p</option>)}
                </Select>
              </div>
              <Range label={t('export.quality')} value={o.quality} min={10} max={100} step={5} unit="%" onChange={(v) => set({ quality: v })} />
              <div className="rounded-xl border border-line p-3 space-y-2" data-testid="vid-repeat">
                <p className="text-sm font-medium flex items-center gap-1.5"><Repeat className="size-4" />{t('vid.repeatOut')}</p>
                <div className="flex items-center gap-2"><input type="number" min={1} max={20} value={o.repeatCount} onChange={(e) => set({ repeatCount: Math.max(1, Math.min(20, +e.target.value || 1)) })} className="w-20 h-9 rounded-lg bg-panel border border-line px-2 text-sm" dir="ltr" aria-label={t('vid.repeatOut')} /><span className="text-xs text-muted">{t('vid.repeatOutDesc')}</span></div>
              </div>
              <Toggle checked={save} onChange={setSave} label={t('studio.saveToFiles')} desc={t('studio.saveToFilesDesc')} />
              <Button variant="primary" className="w-full" loading={busy} icon={<Wand2 className="size-4" />} onClick={render}>{t('vid.render')}</Button>
            </div>
          )}
        </aside>
      </div>
      <MediaPicker open={!!picker} onClose={() => setPicker(null)} multiple={picker === 'append'}
        categories={picker === 'music' ? ['audio', 'video'] : picker === 'wm' ? ['image'] : ['video']}
        onPick={(fs) => { if (picker === 'main') { setMain(fs[0]); setO({ ...E0 }); setTexts([]); setName(`${fs[0].name.replace(/\.[^.]+$/, '')} (edited)`); } else if (picker === 'music') setMusic(fs[0]); else if (picker === 'wm') setWm(fs[0]); else setAppends([...appends, ...fs].slice(0, 20)); }} />
    </div>
  );
}

function Range({ label, value, min, max, step, unit = '', onChange }: { label: React.ReactNode; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="flex justify-between text-sm mb-1.5"><span className="flex items-center gap-1.5 font-medium">{label}</span><span className="text-brand font-semibold" dir="ltr">{Math.round(value * 100) / 100}{unit}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} className="w-full" />
    </label>
  );
}

function JobsList({ jobs, onCancel, onDownload }: { jobs: any[]; onCancel: (id: string) => void; onDownload: (j: any) => void }) {
  const { t } = usePrefs();
  if (!jobs.length) return null;
  return (
    <div className="mt-4 rounded-2xl border border-line bg-card divide-y divide-line" data-testid="vid-jobs">
      <p className="px-4 py-2.5 text-sm font-bold">{t('vid.renders')}</p>
      {jobs.map((j) => (
        <div key={j.id} className="px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex-1 min-w-0"><p className="text-sm font-semibold truncate" dir="auto">{j.output_name}</p><p className="text-xs text-faint">{t(`jobs.${j.status}`)}{j.output_size_bytes ? ` · ${formatBytes(j.output_size_bytes)}` : ''}</p></div>
            {j.saved_file_id && <Badge color="#22c55e"><FolderCheck className="size-3" />{t('studio.savedBadge')}</Badge>}
            {(j.status === 'queued' || j.status === 'processing') && <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={() => onCancel(j.id)}>{t('common.cancel')}</Button>}
            {j.status === 'completed' && j.has_output && <Button size="sm" variant="primary" icon={<Download className="size-4" />} onClick={() => onDownload(j)}>{t('common.download')}</Button>}
          </div>
          {(j.status === 'queued' || j.status === 'processing') && <div className={cx('mt-2')}><Progress value={j.progress} indeterminate={j.status === 'queued'} /></div>}
          {j.status === 'failed' && j.error_message && <p className="text-xs text-red-400 mt-1">{j.error_message}</p>}
        </div>
      ))}
    </div>
  );
}
