import { useEffect, useState } from 'react';
import { Copy as CopyIcon, Trash2 } from 'lucide-react';
import { Button, Modal, Spinner, EmptyState } from './ui';
import { get, post } from '../lib/api';
import { useLibrary } from '../context/Library';
import { useToast } from '../context/Toast';
import { usePrefs } from '../lib/i18n';
import { formatBytes, formatDate } from '../lib/format';
import { FileThumb } from './FileThumb';
import type { FileItem } from '../lib/types';

export function DuplicatesModal({ onClose }: { onClose: () => void }) {
  const { refresh, folderById } = useLibrary();
  const { t, lang } = usePrefs();
  const toast = useToast();
  const [groups, setGroups] = useState<{ hash: string; size: number; wasted: number; files: FileItem[] }[] | null>(null);
  const load = () => get('/api/duplicates').then((r) => setGroups(r.groups)).catch((e) => toast(e.message, 'error'));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const trash = async (ids: string[]) => {
    try { await post('/api/items/trash', { fileIds: ids }); toast(t('dupes.moved', { n: ids.length })); await refresh(); await load(); } catch (e: any) { toast(e.message, 'error'); }
  };
  const total = groups?.reduce((s, g) => s + g.wasted, 0) ?? 0;
  return (
    <Modal open onClose={onClose} size="lg" title={<span className="flex items-center gap-2"><CopyIcon className="size-5 text-brand" />{t('dupes.title')}</span>}>
      {!groups ? <div className="py-10 flex justify-center"><Spinner /></div> : groups.length === 0 ? (
        <EmptyState icon={<CopyIcon className="size-7" />} title={t('dupes.none')} desc={t('dupes.noneDesc')} />
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-sm text-muted">{t('dupes.summary', { n: groups.length, size: formatBytes(total) })}</p>
            <Button size="sm" variant="danger" icon={<Trash2 className="size-4" />} onClick={() => trash(groups.flatMap((g) => g.files.slice(1).map((f) => f.id)))}>{t('dupes.keepOldest')}</Button>
          </div>
          {groups.map((g) => (
            <div key={g.hash} className="rounded-xl border border-line">
              <div className="px-4 py-2 text-xs text-faint border-b border-line flex justify-between"><span>{g.files.length} × {formatBytes(g.size)}</span><code dir="ltr">{g.hash.slice(0, 12)}…</code></div>
              {g.files.map((f, i) => (
                <div key={f.id} className="flex items-center gap-3 px-4 py-2.5 border-b border-line last:border-0">
                  <div className="size-12 rounded-lg overflow-hidden bg-elevated shrink-0"><FileThumb file={f} /></div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm truncate">{f.name}</p>
                    <p className="text-xs text-faint">{f.folder_id ? folderById.get(f.folder_id)?.name : t('nav.files')} · {formatDate(f.created_at, lang, true)}{i === 0 && ` · ${t('dupes.oldest')}`}</p>
                  </div>
                  <Button size="sm" variant="ghost" icon={<Trash2 className="size-4 text-red-400" />} onClick={() => trash([f.id])}>{t('common.delete')}</Button>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
