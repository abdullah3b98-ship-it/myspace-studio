import { useCallback, useEffect, useState } from 'react';
import { Download, Wand2, X, Trash2, Film, CheckCircle2, Info } from 'lucide-react';
import { Button, Modal, Progress, Spinner, Badge, IconButton } from './ui';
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
      {data && (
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
