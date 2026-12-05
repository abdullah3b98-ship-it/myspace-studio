import { useState } from 'react';
import { DownloadCloud, X, RotateCcw, Download, Trash2, CheckCircle2, AlertTriangle, Loader2, Ban, Film, FileOutput, Archive, File as FileIcon, Clock, Clapperboard, Presentation, FolderPlus, FolderCheck } from 'lucide-react';
import { post } from '../lib/api';
import { useLibrary } from '../context/Library';
import { useDownloads, type DownloadItem } from '../context/Downloads';
import { useJobs } from '../context/Jobs';
import { useToast } from '../context/Toast';
import { usePrefs } from '../lib/i18n';
import { formatBytes, timeAgo } from '../lib/format';
import { PageHeader } from '../components/Layout';
import { Button, Card, Progress, Segmented, EmptyState, IconButton, Badge } from '../components/ui';
import type { Job } from '../lib/types';

type Tab = 'active' | 'completed' | 'failed' | 'history';

export function DownloadsPage() {
  const dl = useDownloads();
  const jobs = useJobs();
  const toast = useToast();
  const { t, lang } = usePrefs();
  const [tab, setTab] = useState<Tab>('active');
  const isActiveJob = (j: Job) => j.status === 'queued' || j.status === 'processing';
  const groups = {
    active: { jobs: jobs.jobs.filter(isActiveJob), dls: dl.items.filter((d) => d.status === 'downloading') },
    completed: { jobs: jobs.jobs.filter((j) => j.status === 'completed'), dls: dl.items.filter((d) => d.status === 'completed') },
    failed: { jobs: jobs.jobs.filter((j) => j.status === 'failed' || j.status === 'canceled'), dls: dl.items.filter((d) => d.status === 'failed' || d.status === 'canceled') },
    history: { jobs: jobs.jobs.filter((j) => !isActiveJob(j)), dls: dl.items.filter((d) => d.status !== 'downloading') },
  };
  const g = groups[tab];
  const n = (k: Tab) => groups[k].jobs.length + groups[k].dls.length;
  const safe = (fn: () => Promise<unknown>) => fn().catch((e: any) => toast(e.message, 'error'));
  const downloadJob = (j: Job) => dl.start({ name: j.output_name || 'export', url: `/api/jobs/${j.id}/output`, size: j.output_size_bytes ?? undefined, kind: 'export' });

  return (
    <>
      <PageHeader icon={<DownloadCloud className="size-5" />} title={t('nav.downloads')} desc={t('page.downloadsDesc')}
        actions={tab === 'history' && n('history') > 0 && <Button variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => { dl.clear(); safe(jobs.clear); }}>{t('dl.clearHistory')}</Button>} />
      <div className="mb-5 overflow-x-auto">
        <Segmented value={tab} onChange={setTab} options={(['active', 'completed', 'failed', 'history'] as Tab[]).map((k) => ({ value: k, label: <>{t(`dl.tab.${k}`)}{n(k) > 0 && <span className="text-[10px] rounded-full bg-brand/20 text-brand px-1.5">{n(k)}</span>}</> }))} />
      </div>
      {g.jobs.length === 0 && g.dls.length === 0 ? (
        <EmptyState icon={<DownloadCloud className="size-7" />} title={t(`dl.empty.${tab}`)} desc={t('dl.emptyDesc')} />
      ) : (
        <div className="space-y-6">
          {g.jobs.length > 0 && (
            <section>
              <h2 className="text-sm font-bold mb-2 text-muted">{t('dl.serverJobs')}</h2>
              <Card className="divide-y divide-line overflow-hidden">
                {g.jobs.map((j) => <JobRow key={j.id} j={j} lang={lang} onCancel={() => safe(() => jobs.cancel(j.id))} onRetry={() => safe(() => jobs.retry(j.id))} onRemove={() => safe(() => jobs.remove(j.id))} onDownload={() => downloadJob(j)} />)}
              </Card>
            </section>
          )}
          {g.dls.length > 0 && (
            <section>
              <h2 className="text-sm font-bold mb-2 text-muted">{t('dl.deviceDownloads')}</h2>
              <Card className="divide-y divide-line overflow-hidden">
                {g.dls.map((d) => <DlRow key={d.id} d={d} lang={lang} onCancel={() => dl.cancel(d.id)} onRetry={() => dl.retry(d.id)} onRemove={() => dl.remove(d.id)} />)}
              </Card>
            </section>
          )}
        </div>
      )}
    </>
  );
}

function StatusBadge({ s }: { s: string }) {
  const { t } = usePrefs();
  const m: Record<string, [string, any]> = {
    queued: ['#64748b', Clock], processing: ['#3b82f6', Loader2], downloading: ['#3b82f6', Loader2], completed: ['#22c55e', CheckCircle2], failed: ['#ef4444', AlertTriangle], canceled: ['#f59e0b', Ban],
  };
  const [c, I] = m[s] ?? ['#64748b', Clock];
  return <Badge color={c}><I className={`size-3 ${s === 'processing' || s === 'downloading' ? 'animate-spin' : ''}`} />{t(`jobs.${s}`)}</Badge>;
}

function JobRow({ j, lang, onCancel, onRetry, onRemove, onDownload }: { j: Job; lang: string; onCancel: () => void; onRetry: () => void; onRemove: () => void; onDownload: () => void }) {
  const { t } = usePrefs();
  const Icon = j.job_type === 'video_quality' || j.job_type === 'video_custom' ? Film : j.job_type === 'video_edit' ? Clapperboard : j.job_type === 'slides_video' ? Presentation : j.job_type === 'zip_export' ? Archive : FileOutput;
  const lib = useLibrary();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const saveToFiles = async () => { setSaving(true); try { await post(`/api/jobs/${j.id}/save`); await lib.refresh(); toast(t('studio.savedToast'), 'success'); } catch (e: any) { toast(e.message, 'error'); } finally { setSaving(false); } };
  const active = j.status === 'queued' || j.status === 'processing';
  return (
    <div className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="size-10 rounded-xl bg-elevated flex items-center justify-center shrink-0"><Icon className="size-5 text-brand2" /></div>
        <div className="flex-1 min-w-[180px]">
          <p className="text-sm font-semibold truncate" dir="auto">{j.output_name}</p>
          <p className="text-xs text-faint flex flex-wrap gap-x-3">
            <span>{t(`jobs.type.${j.job_type}`)}</span>
            {j.target_format && <span className="uppercase">{j.target_format}</span>}{j.target_quality && <span>{j.target_quality}</span>}
            {j.output_size_bytes ? <span>{formatBytes(j.output_size_bytes)}</span> : null}
            <span>{timeAgo(j.created_at, lang)}</span>
          </p>
        </div>
        <StatusBadge s={j.status} />
        {active && <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={onCancel}>{t('common.cancel')}</Button>}
        {j.saved_file_id && <Badge color="#22c55e"><FolderCheck className="size-3" />{t('studio.savedBadge')}</Badge>}
        {j.status === 'completed' && j.has_output && !j.saved_file_id && j.job_type !== 'zip_export' && <Button size="sm" variant="outline" loading={saving} icon={<FolderPlus className="size-4" />} onClick={saveToFiles}>{t('studio.saveToFiles')}</Button>}
        {j.status === 'completed' && j.has_output && <Button size="sm" variant="primary" icon={<Download className="size-4" />} onClick={onDownload}>{t('dl.redownload')}</Button>}
        {(j.status === 'failed' || j.status === 'canceled') && <Button size="sm" variant="secondary" icon={<RotateCcw className="size-4" />} onClick={onRetry}>{t('common.retry')}</Button>}
        {!active && <IconButton label={t('common.delete')} onClick={onRemove}><Trash2 className="size-4" /></IconButton>}
      </div>
      {active && <div className="flex items-center gap-3 mt-2.5"><Progress value={j.progress} indeterminate={j.status === 'queued'} /><span className="text-xs text-muted tabular-nums w-10 text-end">{j.progress}%</span></div>}
      {j.error_message && j.status === 'failed' && <p className="text-xs text-red-400 mt-2">{j.error_message}</p>}
    </div>
  );
}

function DlRow({ d, lang, onCancel, onRetry, onRemove }: { d: DownloadItem; lang: string; onCancel: () => void; onRetry: () => void; onRemove: () => void }) {
  const { t } = usePrefs();
  const pct = d.total ? (d.loaded / d.total) * 100 : 0;
  const Icon = d.kind === 'zip' ? Archive : d.kind === 'export' ? FileOutput : d.kind === 'rendition' ? Film : FileIcon;
  return (
    <div className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="size-10 rounded-xl bg-elevated flex items-center justify-center shrink-0"><Icon className="size-5 text-brand" /></div>
        <div className="flex-1 min-w-[180px]">
          <p className="text-sm font-semibold truncate" dir="auto">{d.name}</p>
          <p className="text-xs text-faint flex flex-wrap gap-x-3 tabular-nums">
            {d.status === 'downloading' ? <>
              <span>{formatBytes(d.loaded)}{d.total ? ` / ${formatBytes(d.total)}` : ''}</span>
              {d.speed > 0 && <span>{formatBytes(d.speed)}/s</span>}
              {d.total > 0 && d.speed > 0 && <span>{t('dl.eta', { s: Math.max(0, Math.round((d.total - d.loaded) / d.speed)) })}</span>}
            </> : <>
              {d.total ? <span>{formatBytes(d.total)}</span> : null}
              {d.status === 'completed' && d.speed > 0 && <span>{t('dl.avgSpeed', { s: formatBytes(d.speed) })}</span>}
              <span>{timeAgo(new Date(d.finishedAt ?? d.startedAt).toISOString(), lang)}</span>
            </>}
          </p>
        </div>
        <StatusBadge s={d.status} />
        {d.status === 'downloading' && <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={onCancel}>{t('common.cancel')}</Button>}
        {(d.status === 'failed' || d.status === 'canceled') && <Button size="sm" variant="secondary" icon={<RotateCcw className="size-4" />} onClick={onRetry}>{t('common.retry')}</Button>}
        {d.status === 'completed' && <Button size="sm" variant="outline" icon={<Download className="size-4" />} onClick={onRetry}>{t('dl.redownload')}</Button>}
        {d.status !== 'downloading' && <IconButton label={t('common.delete')} onClick={onRemove}><Trash2 className="size-4" /></IconButton>}
      </div>
      {d.status === 'downloading' && <div className="flex items-center gap-3 mt-2.5"><Progress value={pct} indeterminate={!d.total} /><span className="text-xs text-muted tabular-nums w-10 text-end">{d.total ? `${Math.round(pct)}%` : ''}</span></div>}
      {d.error && d.status === 'failed' && <p className="text-xs text-red-400 mt-2">{d.error === 'interrupted' ? t('dl.interrupted') : d.error}</p>}
    </div>
  );
}
