import { useState } from 'react';
import { ChevronDown, ChevronUp, X, RotateCcw, CheckCircle2, AlertTriangle, Loader2, UploadCloud, Copy } from 'lucide-react';
import { useUploads } from '../context/Uploads';
import { usePrefs } from '../lib/i18n';
import { formatBytes } from '../lib/format';
import { IconButton, Progress } from './ui';

export function UploadPanel() {
  const { items, cancel, retry, clearDone } = useUploads();
  const { t } = usePrefs();
  const [min, setMin] = useState(false);
  if (!items.length) return null;
  const activeItems = items.filter((x) => ['queued', 'uploading', 'processing'].includes(x.status));
  const total = items.reduce((s, x) => s + x.size, 0);
  const loaded = items.reduce((s, x) => s + (x.status === 'done' ? x.size : x.loaded), 0);
  return (
    <div className="fixed z-40 bottom-24 sm:bottom-24 end-3 sm:end-6 w-[min(94vw,380px)] rounded-2xl border border-line bg-panel shadow-2xl anim-pop overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-line">
        {activeItems.length ? <Loader2 className="size-4 animate-spin text-brand" /> : <UploadCloud className="size-4 text-brand" />}
        <p className="flex-1 text-sm font-semibold">{activeItems.length ? t('upload.uploading', { n: activeItems.length }) : t('upload.finished')}</p>
        <IconButton label={min ? t('common.expand') : t('common.collapse')} onClick={() => setMin((m) => !m)}>{min ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}</IconButton>
        {!activeItems.length && <IconButton label={t('common.close')} onClick={clearDone}><X className="size-4" /></IconButton>}
      </div>
      <Progress value={(loaded / Math.max(1, total)) * 100} className="rounded-none h-1" />
      {!min && (
        <div className="max-h-72 overflow-y-auto divide-y divide-line">
          {items.map((x) => (
            <div key={x.id} className="px-4 py-2.5">
              <div className="flex items-center gap-2">
                <p className="flex-1 text-sm truncate" dir="auto">{x.name}</p>
                {x.status === 'done' && (x.duplicate ? <span title={t('upload.duplicate')}><Copy className="size-4 text-amber-400" /></span> : <CheckCircle2 className="size-4 text-emerald-400" />)}
                {x.status === 'error' && <><AlertTriangle className="size-4 text-red-400" /><IconButton label={t('common.retry')} onClick={() => retry(x.id)}><RotateCcw className="size-4" /></IconButton></>}
                {['queued', 'uploading'].includes(x.status) && <IconButton label={t('common.cancel')} onClick={() => cancel(x.id)}><X className="size-4" /></IconButton>}
              </div>
              <div className="flex items-center gap-2 text-[11px] text-faint mt-1">
                {x.status === 'uploading' && <><span>{formatBytes(x.loaded)} / {formatBytes(x.size)}</span>{x.speed > 0 && <span>· {formatBytes(x.speed)}/s</span>}</>}
                {x.status === 'queued' && <span>{t('upload.queued')} · {formatBytes(x.size)}</span>}
                {x.status === 'processing' && <span>{t('upload.processing')}</span>}
                {x.status === 'done' && <span>{formatBytes(x.size)}{x.duplicate ? ` · ${t('upload.duplicate')}` : ''}</span>}
                {x.status === 'canceled' && <span>{t('common.canceled')}</span>}
                {x.status === 'error' && <span className="text-red-400 truncate">{x.error}</span>}
              </div>
              {(x.status === 'uploading' || x.status === 'processing') && <Progress className="mt-1.5" value={(x.loaded / Math.max(1, x.size)) * 100} indeterminate={x.status === 'processing'} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
