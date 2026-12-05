import { useMemo, useState } from 'react';
import { FileOutput, Archive } from 'lucide-react';
import { Button, Modal, Select, Segmented } from './ui';
import { post } from '../lib/api';
import { usePrefs } from '../lib/i18n';
import { useJobs } from '../context/Jobs';
import { useToast } from '../context/Toast';
import type { FileItem } from '../lib/types';
import { useNavigate } from 'react-router-dom';

type Group = 'image' | 'video' | 'audio';
const groupOf = (f: FileItem): Group | null => (f.category === 'image' || f.category === 'gif' ? 'image' : f.category === 'video' ? 'video' : f.category === 'audio' ? 'audio' : null);
const FORMATS: Record<Group, string[]> = { image: ['png', 'jpg', 'webp'], video: ['mp4', 'webm', 'mp3', 'wav', 'flac'], audio: ['mp3', 'wav', 'flac'] };
const RES = ['', '2160p', '1440p', '1080p', '720p', '480p', '360p', '240p', '144p'];

export function ExportModal({ files, onClose }: { files: FileItem[]; onClose: () => void }) {
  const { t } = usePrefs();
  const { track } = useJobs();
  const toast = useToast();
  const nav = useNavigate();
  const groups = useMemo(() => [...new Set(files.map(groupOf).filter(Boolean))] as Group[], [files]);
  const [mode, setMode] = useState<'convert' | 'zip'>(groups.length ? 'convert' : 'zip');
  const [group, setGroup] = useState<Group | undefined>(groups[0]);
  const [format, setFormat] = useState(group ? FORMATS[group][0] : '');
  const [quality, setQuality] = useState(85);
  const [resolution, setResolution] = useState('');
  const [bitrate, setBitrate] = useState(192);
  const [sampleRate, setSampleRate] = useState('');
  const [maxDim, setMaxDim] = useState('');
  const [customDim, setCustomDim] = useState('1600');
  const [busy, setBusy] = useState(false);
  const targets = group ? files.filter((f) => groupOf(f) === group) : [];
  const minShort = Math.min(...targets.filter((f) => f.width && f.height).map((f) => Math.min(f.width!, f.height!)), 99999);
  const isAudioOut = ['mp3', 'wav', 'flac'].includes(format);

  const submit = async () => {
    setBusy(true);
    try {
      if (mode === 'zip') {
        await post('/api/exports/zip', { fileIds: files.map((f) => f.id) });
      } else {
        const r = await post('/api/exports', { fileIds: targets.map((f) => f.id), format, quality, resolution: resolution || undefined, bitrate: format === 'mp3' ? bitrate : undefined, sampleRate: sampleRate || undefined, maxDimension: (maxDim === 'custom' ? customDim : maxDim) || undefined });
        if (r.skipped?.length) toast(t('export.skipped', { n: r.skipped.length }), 'info');
      }
      track();
      toast(t('export.started'));
      onClose();
      nav('/downloads');
    } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <Modal open onClose={onClose} title={<span className="flex items-center gap-2"><FileOutput className="size-5 text-brand" />{t('export.title')} ({files.length})</span>}
      footer={<><Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={mode === 'convert' && !targets.length} onClick={submit}>{t('export.start')}</Button></>}>
      <div className="space-y-5">
        <Segmented value={mode} onChange={setMode} options={[{ value: 'convert', label: <><FileOutput className="size-4" />{t('export.convert')}</> }, { value: 'zip', label: <><Archive className="size-4" />ZIP</> }]} />
        {mode === 'zip' ? <p className="text-sm text-muted">{t('export.zipDesc', { n: files.length })}</p> : !groups.length ? (
          <p className="text-sm text-muted">{t('export.noConvertible')}</p>
        ) : (
          <>
            {groups.length > 1 && (
              <Segmented value={group!} onChange={(g) => { setGroup(g); setFormat(FORMATS[g][0]); }} options={groups.map((g) => ({ value: g, label: t(`cat.${g}`) }))} />
            )}
            <div>
              <p className="text-sm font-medium mb-2">{t('export.format')}</p>
              <div className="flex flex-wrap gap-2">
                {FORMATS[group!].map((f) => (
                  <button key={f} onClick={() => setFormat(f)} className={`h-10 px-4 rounded-xl border text-sm font-bold uppercase transition ${format === f ? 'border-brand bg-brand/15 text-brand' : 'border-line hover:bg-elevated'}`}>{f}</button>
                ))}
              </div>
              {group === 'video' && isAudioOut && <p className="text-xs text-faint mt-2">{t('export.extractAudio')}</p>}
            </div>
            {(group === 'image' || (group === 'video' && !isAudioOut)) && (
              <label className="block">
                <span className="flex justify-between text-sm font-medium mb-1.5"><span>{t('export.quality')}</span><span className="text-brand">{quality}%</span></span>
                <input type="range" min={10} max={100} step={5} value={quality} onChange={(e) => setQuality(Number(e.target.value))} className="w-full" />
                {format === 'png' && <span className="text-xs text-faint">{t('export.pngNote')}</span>}
              </label>
            )}
            {group === 'image' && (
              <Select label={t('export.maxDim')} value={maxDim} onChange={(e) => setMaxDim(e.target.value)} className="w-full">
                <option value="">{t('export.originalSize')}</option>
                {[3840, 2560, 1920, 1280, 1024, 640, 320].map((d) => <option key={d} value={d}>{d}px</option>)}
                <option value="custom">{t('export.customSize')}</option>
              </Select>
            )}
            {group === 'image' && maxDim === 'custom' && (
              <input type="number" min={16} max={8192} placeholder="px" value={customDim} onChange={(e) => setCustomDim(e.target.value)} dir="ltr"
                className="w-full h-10 rounded-xl bg-panel border border-line px-3 text-sm outline-none focus:border-brand" aria-label={t('export.customSize')} />
            )}
            {group === 'video' && !isAudioOut && (
              <Select label={t('export.resolution')} value={resolution} onChange={(e) => setResolution(e.target.value)} className="w-full">
                {RES.filter((r) => !r || Number.parseInt(r) < minShort * 0.95).map((r) => <option key={r} value={r}>{r || t('export.keepRes')}</option>)}
              </Select>
            )}
            {format === 'mp3' && (
              <Select label={t('export.bitrate')} value={bitrate} onChange={(e) => setBitrate(Number(e.target.value))} className="w-full">
                {[320, 256, 192, 160, 128, 96, 64].map((b) => <option key={b} value={b}>{b} kbps</option>)}
              </Select>
            )}
            {isAudioOut && (
              <Select label={t('export.sampleRate')} value={sampleRate} onChange={(e) => setSampleRate(e.target.value)} className="w-full">
                <option value="">{t('export.keepRes')}</option>{[48000, 44100, 22050].map((s) => <option key={s} value={s}>{s} Hz</option>)}
              </Select>
            )}
            <p className="text-xs text-faint">{t('export.note', { n: targets.length })}</p>
          </>
        )}
      </div>
    </Modal>
  );
}
