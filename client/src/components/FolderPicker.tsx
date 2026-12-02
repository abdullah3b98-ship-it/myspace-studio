import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Folder as FolderIcon, Home, FolderPlus } from 'lucide-react';
import { Button, Modal, cx } from './ui';
import { useLibrary } from '../context/Library';
import { usePrefs } from '../lib/i18n';
import { post } from '../lib/api';
import { useDialogs } from './Dialogs';
import { useToast } from '../context/Toast';

/** Choose a destination folder (for move / copy). `exclude` hides a folder and its subtree. */
export function FolderPicker({ open, title, confirmLabel, exclude, onClose, onPick }: { open: boolean; title: string; confirmLabel: string; exclude?: string[]; onClose: () => void; onPick: (folderId: string | null) => void }) {
  const { folders, folderById, refresh } = useLibrary();
  const { t, dir } = usePrefs();
  const [cur, setCur] = useState<string | null>(null);
  const dialogs = useDialogs();
  const toast = useToast();
  const excluded = useMemo(() => {
    const s = new Set(exclude ?? []);
    let grew = true;
    while (grew) { grew = false; for (const f of folders) if (f.parent_id && s.has(f.parent_id) && !s.has(f.id)) { s.add(f.id); grew = true; } }
    return s;
  }, [folders, exclude]);
  const children = folders.filter((f) => f.parent_id === cur && !excluded.has(f.id));
  const crumbs: { id: string | null; name: string }[] = [];
  for (let id = cur; id; id = folderById.get(id)?.parent_id ?? null) crumbs.unshift({ id, name: folderById.get(id)?.name ?? '' });
  const Chevron = dir === 'rtl' ? ChevronLeft : ChevronRight;

  const newFolder = async () => {
    const name = await dialogs.prompt({ title: t('folder.new'), label: t('common.name') });
    if (!name) return;
    try { const r = await post('/api/folders', { name, parentId: cur }); await refresh(); setCur(r.folder.id); } catch (e: any) { toast(e.message, 'error'); }
  };

  return (
    <Modal open={open} onClose={onClose} title={title}
      footer={<><Button variant="ghost" icon={<FolderPlus className="size-4" />} onClick={newFolder} className="me-auto">{t('folder.new')}</Button><Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" onClick={() => onPick(cur)}>{confirmLabel}</Button></>}>
      <div className="flex items-center gap-1 text-sm mb-3 flex-wrap">
        <button onClick={() => setCur(null)} className={cx('inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-elevated', !cur && 'text-brand font-semibold')}><Home className="size-4" />{t('nav.files')}</button>
        {crumbs.map((c) => (<span key={c.id} className="inline-flex items-center gap-1"><Chevron className="size-3.5 text-faint" /><button onClick={() => setCur(c.id)} className="px-2 py-1 rounded-lg hover:bg-elevated">{c.name}</button></span>))}
      </div>
      <div className="rounded-xl border border-line divide-y divide-line max-h-80 overflow-y-auto">
        {children.length === 0 && <p className="text-sm text-faint p-4 text-center">{t('folder.noSub')}</p>}
        {children.map((f) => (
          <button key={f.id} onClick={() => setCur(f.id)} className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-elevated text-start">
            <FolderIcon className="size-5" style={{ color: f.color }} fill={`${f.color}33`} />
            <span className="flex-1 text-sm truncate">{f.name}</span>
            <Chevron className="size-4 text-faint" />
          </button>
        ))}
      </div>
    </Modal>
  );
}
