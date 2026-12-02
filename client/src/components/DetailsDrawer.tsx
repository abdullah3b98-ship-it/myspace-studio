import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Save, Lock, Globe, Star } from 'lucide-react';
import { Button, IconButton, Textarea, Badge } from './ui';
import { patch } from '../lib/api';
import { useLibrary } from '../context/Library';
import { useToast } from '../context/Toast';
import { usePrefs } from '../lib/i18n';
import { CATEGORY_META, formatBytes, formatDate, formatDuration } from '../lib/format';
import { FileThumb } from './FileThumb';

export function DetailsDrawer({ fileId, onClose }: { fileId: string; onClose: () => void }) {
  const { fileById, folderById, tagById, patchFile, files } = useLibrary();
  const { t, lang } = usePrefs();
  const toast = useToast();
  const f = fileById.get(fileId);
  const [notes, setNotes] = useState(f?.notes ?? '');
  const [saving, setSaving] = useState(false);
  useEffect(() => { setNotes(f?.notes ?? ''); }, [fileId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!f) return null;
  const dupes = f.sha256_hash ? files.filter((x) => x.sha256_hash === f.sha256_hash && x.id !== f.id) : [];
  const Icon = CATEGORY_META[f.category].icon;
  const rows: [string, string | undefined | null][] = [
    [t('details.type'), `${t(`cat.${f.category}`)} · ${f.mime_type}`],
    [t('details.size'), formatBytes(f.size_bytes)],
    [t('details.dimensions'), f.width && f.height ? `${f.width} × ${f.height}` : null],
    [t('details.duration'), f.duration_seconds ? formatDuration(f.duration_seconds) : null],
    [t('details.bitrate'), f.bitrate ? `${Math.round(f.bitrate / 1000)} kbps` : null],
    [t('details.fps'), f.fps ? String(f.fps) : null],
    [t('details.folder'), f.folder_id ? folderById.get(f.folder_id)?.name : t('nav.files')],
    [t('details.uploaded'), formatDate(f.created_at, lang, true)],
    [t('details.modified'), formatDate(f.updated_at, lang, true)],
    ['SHA-256', f.sha256_hash ? `${f.sha256_hash.slice(0, 16)}…` : null],
  ];
  const save = async () => {
    setSaving(true);
    try { await patch(`/api/files/${f.id}`, { notes }); patchFile(f.id, { notes }); toast(t('details.notesSaved')); } catch (e: any) { toast(e.message, 'error'); } finally { setSaving(false); }
  };
  return createPortal(
    <div className="fixed inset-0 z-[65]" onMouseDown={onClose}>
      <div className="absolute inset-0 bg-black/40" />
      <aside onMouseDown={(e) => e.stopPropagation()} className="absolute inset-y-0 end-0 w-full sm:w-[400px] bg-panel border-s border-line shadow-2xl flex flex-col anim-in">
        <div className="flex items-center justify-between px-5 py-4 border-b border-line">
          <h2 className="font-bold flex items-center gap-2"><Icon className="size-5" style={{ color: CATEGORY_META[f.category].color }} />{t('details.title')}</h2>
          <IconButton label={t('common.close')} onClick={onClose}><X className="size-5" /></IconButton>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="aspect-video rounded-xl overflow-hidden bg-elevated"><FileThumb file={f} big /></div>
          <div>
            <h3 className="font-bold break-words">{f.name}</h3>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {f.is_public ? <Badge color="#22c55e"><Globe className="size-3" />{t('common.public')}</Badge> : <Badge color="#64748b"><Lock className="size-3" />{t('common.private')}</Badge>}
              {f.is_favorite && <Badge color="#f59e0b"><Star className="size-3" />{t('nav.favorites')}</Badge>}
              {f.tag_ids.map((id) => tagById.get(id)).filter(Boolean).map((tg) => <Badge key={tg!.id} color={tg!.color}>#{tg!.name}</Badge>)}
              {dupes.length > 0 && <Badge color="#ef4444">{t('details.dupes', { n: dupes.length })}</Badge>}
            </div>
          </div>
          <dl className="rounded-xl border border-line divide-y divide-line text-sm">
            {rows.filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 px-4 py-2.5"><dt className="text-muted shrink-0">{k}</dt><dd className="text-end break-all" dir="auto">{v}</dd></div>
            ))}
          </dl>
          <div>
            <Textarea label={t('details.notes')} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('details.notesPh')} maxLength={5000} />
            <Button className="mt-2" size="sm" variant="primary" icon={<Save className="size-4" />} loading={saving} disabled={notes === f.notes} onClick={save}>{t('common.save')}</Button>
          </div>
        </div>
      </aside>
    </div>, document.body);
}
