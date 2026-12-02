import { useState } from 'react';
import { Plus, Images, ListMusic, Check } from 'lucide-react';
import { Button, Modal, Input } from './ui';
import { post } from '../lib/api';
import { useLibrary } from '../context/Library';
import { useToast } from '../context/Toast';
import { usePrefs } from '../lib/i18n';
import type { FileItem } from '../lib/types';

export function CollectionModal({ kind, files, onClose }: { kind: 'albums' | 'playlists'; files: FileItem[]; onClose: () => void }) {
  const lib = useLibrary();
  const { t } = usePrefs();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const list = kind === 'albums' ? lib.albums : lib.playlists;
  const allowed = files.filter((f) => (kind === 'albums' ? ['image', 'gif', 'video'] : ['audio', 'video']).includes(f.category));
  const ids = allowed.map((f) => f.id);
  const Icon = kind === 'albums' ? Images : ListMusic;

  const add = async (id: string) => {
    try { const r = await post(`/api/${kind}/${id}/items`, { fileIds: ids }); await lib.refresh(); toast(t('coll.added', { n: r.added })); onClose(); } catch (e: any) { toast(e.message, 'error'); }
  };
  const create = async () => {
    try { await post(`/api/${kind}`, { title, fileIds: ids }); await lib.refresh(); toast(t('coll.created')); onClose(); } catch (e: any) { toast(e.message, 'error'); }
  };
  return (
    <Modal open onClose={onClose} title={<span className="flex items-center gap-2"><Icon className="size-5 text-brand" />{kind === 'albums' ? t('coll.addToAlbum') : t('coll.addToPlaylist')}</span>}>
      {allowed.length === 0 ? <p className="text-sm text-muted">{kind === 'albums' ? t('coll.albumOnly') : t('coll.playlistOnly')}</p> : (
        <div className="space-y-4">
          {allowed.length < files.length && <p className="text-xs text-faint">{t('coll.someSkipped', { n: files.length - allowed.length })}</p>}
          <form className="flex gap-2 items-end" onSubmit={(e) => { e.preventDefault(); if (title.trim()) create(); }}>
            <div className="flex-1"><Input label={kind === 'albums' ? t('coll.newAlbum') : t('coll.newPlaylist')} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} /></div>
            <Button type="submit" variant="primary" icon={<Plus className="size-4" />} disabled={!title.trim()}>{t('common.create')}</Button>
          </form>
          <div className="rounded-xl border border-line divide-y divide-line max-h-72 overflow-y-auto">
            {list.length === 0 && <p className="p-4 text-sm text-faint text-center">{t('coll.none')}</p>}
            {list.map((c) => {
              const has = ids.every((id) => c.file_ids.includes(id));
              return (
                <button key={c.id} disabled={has} onClick={() => add(c.id)} className="w-full flex items-center gap-3 px-4 py-3 hover:bg-elevated text-start disabled:opacity-60">
                  <Icon className="size-5 text-muted" />
                  <span className="flex-1 text-sm">{c.title}<span className="text-faint text-xs ms-2">({c.file_ids.length})</span></span>
                  {has && <Check className="size-4 text-emerald-400" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </Modal>
  );
}
