import { useState, type ReactNode } from 'react';
import { Download, FolderPlus, FileOutput } from 'lucide-react';
import { Button, Modal, Progress, Toggle, cx } from '../components/ui';
import { usePrefs } from '../lib/i18n';

export interface ExportOption { id: string; label: string; desc: string; icon: ReactNode; noSave?: boolean }

/** Pick an export format + "save to My Files" vs download, then run it with progress. */
export function ExportDialog({ open, onClose, options, run, title }: { open: boolean; onClose: () => void; options: ExportOption[]; title?: string; run: (id: string, save: boolean, progress: (p: number, label?: string) => void) => Promise<void> }) {
  const { t } = usePrefs();
  const [sel, setSel] = useState(options[0]?.id);
  const [save, setSave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState<{ p: number; label?: string } | null>(null);
  const opt = options.find((o) => o.id === sel);
  const go = async () => {
    setBusy(true); setProg({ p: 0 });
    try { await run(sel!, save && !opt?.noSave, (p, label) => setProg({ p, label })); onClose(); }
    catch { /* run() reports its own errors */ } finally { setBusy(false); setProg(null); }
  };
  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} title={<span className="flex items-center gap-2"><FileOutput className="size-5 text-brand" />{title ?? t('studio.export')}</span>}
      footer={<><Button variant="ghost" disabled={busy} onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} onClick={go} icon={save && !opt?.noSave ? <FolderPlus className="size-4" /> : <Download className="size-4" />}>{save && !opt?.noSave ? t('studio.saveToFiles') : t('common.download')}</Button></>}>
      <div className="space-y-4" data-testid="export-dialog">
        <div className="grid sm:grid-cols-2 gap-2">
          {options.map((o) => (
            <button key={o.id} onClick={() => setSel(o.id)} data-format={o.id} className={cx('text-start rounded-xl border p-3 flex gap-3 transition', sel === o.id ? 'border-brand bg-brand/10' : 'border-line hover:bg-elevated')}>
              <span className={cx('size-9 rounded-lg flex items-center justify-center shrink-0', sel === o.id ? 'bg-brand text-white' : 'bg-elevated text-muted')}>{o.icon}</span>
              <span className="min-w-0"><span className="block text-sm font-bold">{o.label}</span><span className="block text-xs text-muted">{o.desc}</span></span>
            </button>
          ))}
        </div>
        {!opt?.noSave && <Toggle checked={save} onChange={setSave} label={t('studio.saveToFiles')} desc={t('studio.saveToFilesDesc')} />}
        {prog && <div><Progress value={prog.p} indeterminate={prog.p <= 0} /><p className="text-xs text-muted mt-1.5">{prog.label ?? t('studio.exporting')}</p></div>}
      </div>
    </Modal>
  );
}
