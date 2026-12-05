import { useCallback, useEffect, useState } from 'react';
import { Download, Wand2, X, Trash2, Film, CheckCircle2, Info, SlidersHorizontal, Sparkles, FolderCheck } from 'lucide-react';
import { Button, Modal, Progress, Spinner, Badge, IconButton, Segmented, Select, Toggle, Input } from './ui';
import { get, post, del } from '../lib/api';
import { formatBytes, formatDuration } from '../lib/format';
import { usePrefs } from '../lib/i18n';
import { useJobs } from '../context/Jobs';
import { useDownloads } from '../context/Downloads';
import { useToast } from '../context/Toast';
import type { FileItem } from '../lib/types';

const QNAME: Record<string, string> = { '2160p': '4K', '1440p': '2K', '1080p': 'Full HD', '720p': 'HD' };

export function QualityModal({ file, onClose }: { file: FileItem; onClose: () => void }) {
  const { t } = usePrefs();
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<'presets' | 'custom'>('presets');
  const { jobs, track, cancel } = useJobs();
  const dl = useDownloads();
  const toast = useToast();

  const load = useCallback(() => get(`/api/files/${file.id}/qualities`).then(setData).catch((e) => setErr(e.message)), [file.id]);
  useEffect(() => { load(); }, [load]);

  const myJobs = jobs.filter((j) => j.job_type === 'video_quality' && j.source_file_ids[0] === file.id);
  const sig = myJobs.map((j) => `${j.id}:${j.status}`).join(',');
  useEffect(() => { if (data) load(); /* reload when a conversion finishes */ }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps

  const convert = async (quality: string) => {
    setBusy(quality);
    try { await post(`/api/files/${file.id}/renditions`, { quality }); track(); toast(t('quality.started', { q: quality })); await load(); }
    catch (e: any) { toast(e.message, 'error'); } finally { setBusy(null); }
  };
  const base = file.name.replace(/\.[^.]+$/, '');

  return (
    <Modal open onClose={onClose} size="lg" title={<span className="flex items-center gap-2"><Film className="size-5 text-brand2" />{t('quality.title')}</span>}>
      {err && <p className="text-red-400 text-sm">{err}</p>}
      {!data && !err && <div className="py-10 flex justify-center"><Spinner /></div>}
      {data && <div className="mb-5"><Segmented value={tab} onChange={setTab} options={[{ value: 'presets', label: <><Sparkles className="size-4" />{t('quality.presets')}</> }, { value: 'custom', label: <><SlidersHorizontal className="size-4" />{t('quality.custom')}</> }]} /></div>}
      {data && tab === 'custom' && <CustomQuality file={file} source={data.source} />}
      {data && tab === 'presets' && (
        <div className="space-y-6">
          <div className="rounded-xl bg-elevated/60 border border-line p-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <span className="font-semibold truncate max-w-full">{file.name}</span>
            {data.source.width && <span className="text-muted" dir="ltr">{data.source.width}×{data.source.height} · {data.source.label}</span>}
            <span className="text-muted">{formatBytes(data.source.size)}</span>
            {data.source.duration > 0 && <span className="text-muted">{formatDuration(data.source.duration)}</span>}
            {data.source.fps && <span className="text-muted">{data.source.fps} fps</span>}
          </div>

          <section>
            <h3 className="text-sm font-bold mb-2 flex items-center gap-2"><CheckCircle2 className="size-4 text-emerald-400" />{t('quality.available')}</h3>
            <div className="rounded-xl border border-line divide-y divide-line">
              {data.available.map((a: any) => (
                <div key={a.id ?? 'orig'} className="flex items-center gap-3 px-4 py-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 font-semibold text-sm">
                      {a.label}{QNAME[a.label] && <Badge color="#3b82f6">{QNAME[a.label]}</Badge>}
                      {a.kind === 'original' ? <Badge color="#22c55e">{t('quality.original')}</Badge> : <Badge color="#8b5cf6">{a.format?.toUpperCase()}</Badge>}
                    </div>
                    <div className="text-xs text-muted mt-0.5" dir="ltr">{a.width ? `${a.width}×${a.height} · ` : ''}{formatBytes(a.size)}</div>
                  </div>
                  {a.kind === 'rendition' && (
                    <IconButton label={t('common.delete')} onClick={async () => { try { await del(`/api/renditions/${a.id}`); await load(); } catch (e: any) { toast(e.message, 'error'); } }}><Trash2 className="size-4 text-red-400" /></IconButton>
                  )}
                  <Button size="sm" variant={a.kind === 'original' ? 'outline' : 'primary'} icon={<Download className="size-4" />}
                    onClick={() => dl.start(a.kind === 'original'
                      ? { name: file.name, url: `/api/files/${file.id}/content?download=1`, size: a.size, kind: 'file' }
                      : { name: `${base} (${a.label}).${a.format}`, url: `/api/renditions/${a.id}/content?download=1`, size: a.size, kind: 'rendition' })}>
                    {t('common.download')}
                  </Button>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h3 className="text-sm font-bold mb-1 flex items-center gap-2"><Wand2 className="size-4 text-brand2" />{t('quality.convert')}</h3>
            <p className="text-xs text-faint mb-2">{t('quality.convertDesc')}</p>
            {data.convertible.length === 0 && <p className="text-sm text-muted rounded-xl border border-line p-4">{t('quality.noLower')}</p>}
            <div className="rounded-xl border border-line divide-y divide-line">
              {data.convertible.map((c: any) => {
                const job = myJobs.find((j) => j.target_quality === c.label && (j.status === 'queued' || j.status === 'processing'));
                return (
                  <div key={c.label} className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 font-semibold text-sm">{c.label}{c.name && <Badge color="#3b82f6">{c.name}</Badge>}</div>
                        <div className="text-xs text-muted mt-0.5"><span dir="ltr">{c.width}×{c.height}</span> · {t('quality.estimated')} ≈ {formatBytes(c.estimatedSize)}</div>
                      </div>
                      {c.existsMp4 ? <Badge color="#22c55e">{t('quality.ready')}</Badge> : job ? (
                        <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={() => cancel(job.id)}>{t('common.cancel')}</Button>
                      ) : (
                        <Button size="sm" variant="secondary" icon={<Wand2 className="size-4" />} loading={busy === c.label} onClick={() => convert(c.label)}>{t('quality.convertBtn')}</Button>
                      )}
                    </div>
                    {job && (
                      <div className="mt-2 flex items-center gap-3">
                        <Progress value={job.progress} indeterminate={job.status === 'queued'} />
                        <span className="text-xs text-muted w-20 text-end">{job.status === 'queued' ? t('jobs.queued') : `${job.progress}%`}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {data.source.label && data.convertible.length < 8 && (
              <p className="text-xs text-faint mt-2 flex items-start gap-1.5"><Info className="size-3.5 mt-0.5 shrink-0" />{t('quality.hiddenNote', { q: data.source.label })}</p>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}

const RES_PRESETS: [string, number, number][] = [['3840×2160 (4K)', 3840, 2160], ['2560×1440 (2K)', 2560, 1440], ['1920×1080', 1920, 1080], ['1280×720', 1280, 720], ['854×480', 854, 480], ['640×360', 640, 360], ['426×240', 426, 240], ['1080×1920 (9:16)', 1080, 1920], ['1080×1080 (1:1)', 1080, 1080]];

function CustomQuality({ file, source }: { file: FileItem; source: any }) {
  const { t } = usePrefs();
  const { jobs, track, cancel } = useJobs();
  const dl = useDownloads();
  const toast = useToast();
  const [width, setWidth] = useState<string>(source.width ? String(source.width) : '');
  const [height, setHeight] = useState<string>(source.height ? String(source.height) : '');
  const [keepAspect, setKeepAspect] = useState(true);
  const [mode, setMode] = useState<'crf' | 'bitrate'>('crf');
  const [crf, setCrf] = useState(23);
  const [bitrate, setBitrate] = useState(2500);
  const [fps, setFps] = useState('');
  const [format, setFormat] = useState<'mp4' | 'webm'>('mp4');
  const [audio, setAudio] = useState(128);
  const [save, setSave] = useState(false);
  const [busy, setBusy] = useState(false);
  const ratio = source.width && source.height ? source.width / source.height : 16 / 9;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const onW = (v: string) => { setWidth(v); if (keepAspect && +v > 0) setHeight(String(even(+v / ratio))); };
  const onH = (v: string) => { setHeight(v); if (keepAspect && +v > 0) setWidth(String(even(+v * ratio))); };
  const estimate = mode === 'bitrate' && source.duration ? ((bitrate + audio) * 1000 / 8) * source.duration : null;
  const mine = jobs.filter((j) => j.job_type === 'video_custom' && j.source_file_ids[0] === file.id).slice(0, 5);

  const start = async () => {
    setBusy(true);
    try {
      await post(`/api/files/${file.id}/custom-export`, {
        width: width ? +width : undefined, height: height ? +height : undefined, keepAspect,
        crf: mode === 'crf' ? crf : undefined, bitrateKbps: mode === 'bitrate' ? bitrate : undefined,
        fps: fps ? +fps : undefined, format, audioKbps: audio, saveToFiles: save,
      });
      track(); toast(t('quality.customStarted'));
    } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-5" data-testid="custom-quality">
      <p className="text-sm text-muted">{t('quality.customDesc')}</p>
      <div>
        <p className="text-sm font-medium mb-2">{t('quality.resolution')}</p>
        <div className="flex flex-wrap gap-2 mb-3">
          {RES_PRESETS.filter(([, w, h]) => !source.width || Math.max(w, h) <= Math.max(source.width, source.height) * 1.01).map(([l, w, h]) => (
            <button key={l} onClick={() => { setKeepAspect(false); setWidth(String(w)); setHeight(String(h)); }} className={`h-8 px-3 rounded-lg border text-xs font-semibold ${+width === w && +height === h ? 'border-brand bg-brand/15 text-brand' : 'border-line hover:bg-elevated'}`} dir="ltr">{l}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Input label={t('quality.width')} type="number" min={16} max={7680} value={width} onChange={(e) => onW(e.target.value)} dir="ltr" />
          <Input label={t('quality.height')} type="number" min={16} max={7680} value={height} onChange={(e) => onH(e.target.value)} dir="ltr" />
        </div>
        <div className="mt-3"><Toggle checked={keepAspect} onChange={setKeepAspect} label={t('quality.keepAspect')} desc={t('quality.keepAspectDesc')} /></div>
      </div>
      <div>
        <p className="text-sm font-medium mb-2">{t('quality.compression')}</p>
        <Segmented value={mode} onChange={setMode} options={[{ value: 'crf', label: t('quality.byQuality') }, { value: 'bitrate', label: t('quality.byBitrate') }]} />
        {mode === 'crf' ? (
          <label className="block mt-3">
            <span className="flex justify-between text-sm mb-1.5"><span>{t('quality.crf')}</span><span className="text-brand font-semibold" dir="ltr">CRF {crf}</span></span>
            <input type="range" min={14} max={40} value={crf} onChange={(e) => setCrf(+e.target.value)} className="w-full" />
            <span className="flex justify-between text-[11px] text-faint"><span>{t('quality.crfBest')}</span><span>{t('quality.crfSmall')}</span></span>
          </label>
        ) : (
          <label className="block mt-3">
            <span className="flex justify-between text-sm mb-1.5"><span>{t('quality.videoBitrate')}</span><span className="text-brand font-semibold" dir="ltr">{bitrate} kbps</span></span>
            <input type="range" min={200} max={50000} step={100} value={bitrate} onChange={(e) => setBitrate(+e.target.value)} className="w-full" />
          </label>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Select label={t('quality.fps')} value={fps} onChange={(e) => setFps(e.target.value)}>
          <option value="">{t('quality.keepFps')}{source.fps ? ` (${source.fps})` : ''}</option>{[60, 50, 30, 25, 24, 15].map((f) => <option key={f} value={f}>{f} fps</option>)}
        </Select>
        <Select label={t('export.format')} value={format} onChange={(e) => setFormat(e.target.value as any)}><option value="mp4">MP4 (H.264)</option><option value="webm">WebM (VP9)</option></Select>
        <Select label={t('quality.audio')} value={audio} onChange={(e) => setAudio(+e.target.value)}>{[320, 256, 192, 128, 96, 64].map((b) => <option key={b} value={b}>{b} kbps</option>)}</Select>
      </div>
      {estimate ? <p className="text-xs text-faint">{t('quality.estimated')} ≈ {formatBytes(estimate)}</p> : null}
      <Toggle checked={save} onChange={setSave} label={t('studio.saveToFiles')} desc={t('studio.saveToFilesDesc')} />
      <Button variant="primary" className="w-full" loading={busy} icon={<Wand2 className="size-4" />} onClick={start}>{t('quality.customStart')}</Button>
      {mine.length > 0 && (
        <div className="rounded-xl border border-line divide-y divide-line">
          {mine.map((j) => (
            <div key={j.id} className="px-4 py-3">
              <div className="flex items-center gap-3">
                <div className="flex-1 min-w-0"><p className="text-sm font-semibold truncate" dir="auto">{j.output_name}</p><p className="text-xs text-faint">{t(`jobs.${j.status}`)}{j.output_size_bytes ? ` · ${formatBytes(j.output_size_bytes)}` : ''}</p></div>
                {j.saved_file_id && <Badge color="#22c55e"><FolderCheck className="size-3" />{t('studio.savedBadge')}</Badge>}
                {(j.status === 'queued' || j.status === 'processing') && <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={() => cancel(j.id)}>{t('common.cancel')}</Button>}
                {j.status === 'completed' && j.has_output && <Button size="sm" variant="primary" icon={<Download className="size-4" />} onClick={() => dl.start({ name: j.output_name || 'video', url: `/api/jobs/${j.id}/output`, size: j.output_size_bytes ?? undefined, kind: 'export' })}>{t('common.download')}</Button>}
              </div>
              {(j.status === 'queued' || j.status === 'processing') && <div className="mt-2"><Progress value={j.progress} indeterminate={j.status === 'queued'} /></div>}
              {j.status === 'failed' && j.error_message && <p className="text-xs text-red-400 mt-1">{j.error_message}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
