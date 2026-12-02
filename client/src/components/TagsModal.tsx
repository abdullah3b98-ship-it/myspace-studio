import { useState } from 'react';
import { Tag as TagIcon, Plus, Check, Trash2 } from 'lucide-react';
import { Button, Modal, Input, IconButton } from './ui';
import { post, del } from '../lib/api';
import { useLibrary } from '../context/Library';
import { useToast } from '../context/Toast';
import { usePrefs } from '../lib/i18n';
import type { FileItem } from '../lib/types';

const COLORS = ['#3b82f6', '#8b5cf6', '#ec4899', '#ef4444', '#f59e0b', '#22c55e', '#14b8a6', '#64748b'];

export function TagsModal({ files, onClose }: { files: FileItem[]; onClose: () => void }) {
  const { tags, refresh, fileById } = useLibrary();
  const { t } = usePrefs();
  const toast = useToast();
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLORS[1]);
  const ids = files.map((f) => f.id);
  const live = ids.map((id) => fileById.get(id)).filter(Boolean) as FileItem[];
  const state = (tagId: string) => { const n = live.filter((f) => f.tag_ids.includes(tagId)).length; return n === 0 ? 'none' : n === live.length ? 'all' : 'some'; };

  const toggle = async (tagId: string) => {
    try {
      if (state(tagId) === 'all') await post(`/api/tags/${tagId}/unassign`, { fileIds: ids });
      else await post(`/api/tags/${tagId}/assign`, { fileIds: ids });
      await refresh();
    } catch (e: any) { toast(e.message, 'error'); }
  };
  const create = async () => {
    if (!name.trim()) return;
    try { const r = await post('/api/tags', { name: name.trim(), color }); await post(`/api/tags/${r.tag.id}/assign`, { fileIds: ids }); setName(''); await refresh(); }
    catch (e: any) { toast(e.message, 'error'); }
  };

  return (
    <Modal open onClose={onClose} title={<span className="flex items-center gap-2"><TagIcon className="size-5 text-brand2" />{t('tags.title')} ({files.length})</span>} footer={<Button variant="primary" onClick={onClose}>{t('common.done')}</Button>}>
      <div className="space-y-4">
        <form className="flex gap-2 items-end" onSubmit={(e) => { e.preventDefault(); create(); }}>
          <div className="flex-1"><Input label={t('tags.new')} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('tags.placeholder')} maxLength={40} /></div>
          <Button type="submit" variant="primary" icon={<Plus className="size-4" />} disabled={!name.trim()}>{t('common.add')}</Button>
        </form>
        <div className="flex gap-2">{COLORS.map((c) => <button key={c} onClick={() => setColor(c)} className={`size-6 rounded-full transition ${color === c ? 'ring-2 ring-offset-2 ring-offset-panel ring-white/70 scale-110' : ''}`} style={{ background: c }} aria-label={c} />)}</div>
        <div className="rounded-xl border border-line divide-y divide-line max-h-72 overflow-y-auto">
          {tags.length === 0 && <p className="p-4 text-sm text-faint text-center">{t('tags.none')}</p>}
          {tags.map((tg) => {
            const s = state(tg.id);
            return (
              <div key={tg.id} className="flex items-center gap-3 px-4 py-2.5">
                <button onClick={() => toggle(tg.id)} className="flex-1 flex items-center gap-3 text-start">
                  <span className={`size-5 rounded-md border flex items-center justify-center ${s === 'all' ? 'bg-brand border-brand' : s === 'some' ? 'bg-brand/40 border-brand' : 'border-line'}`}>{s !== 'none' && <Check className="size-3.5 text-white" />}</span>
                  <span className="size-2.5 rounded-full" style={{ background: tg.color }} />
                  <span className="text-sm">{tg.name}</span>
                </button>
                <IconButton label={t('common.delete')} onClick={async () => { await del(`/api/tags/${tg.id}`).catch((e) => toast(e.message, 'error')); refresh(); }}><Trash2 className="size-4" /></IconButton>
              </div>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}
