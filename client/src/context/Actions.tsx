import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { post, patch } from '../lib/api';
import { useLibrary } from './Library';
import { useToast } from './Toast';
import { useDownloads } from './Downloads';
import { useT } from '../lib/i18n';
import { useDialogs } from '../components/Dialogs';
import { FolderPicker } from '../components/FolderPicker';
import { ShareModal } from '../components/ShareModal';
import { QualityModal } from '../components/QualityModal';
import { ExportModal } from '../components/ExportModal';
import { TagsModal } from '../components/TagsModal';
import { DetailsDrawer } from '../components/DetailsDrawer';
import { CollectionModal } from '../components/CollectionModal';
import { DuplicatesModal } from '../components/DuplicatesModal';
import { MediaViewer } from '../components/MediaViewer';
import type { FileItem, Folder } from '../lib/types';

interface Actions {
  openViewer: (files: FileItem[], index: number) => void;
  download: (f: FileItem) => void;
  downloadZip: (fileIds: string[], folderIds?: string[], name?: string) => void;
  downloadFolder: (folder: Folder) => void;
  rename: (f: FileItem) => Promise<void>;
  renameFolder: (f: Folder) => Promise<void>;
  newFolder: (parentId: string | null) => Promise<void>;
  move: (files: FileItem[], folders?: Folder[]) => void;
  copy: (files: FileItem[], folder?: Folder) => void;
  trash: (files: FileItem[], folders?: Folder[]) => Promise<boolean>;
  favorite: (files: FileItem[], value?: boolean) => Promise<void>;
  setPublic: (files: FileItem[], value: boolean) => Promise<void>;
  share: (f: FileItem) => void;
  tags: (files: FileItem[]) => void;
  exportFiles: (files: FileItem[]) => void;
  quality: (f: FileItem) => void;
  details: (f: FileItem) => void;
  addTo: (kind: 'albums' | 'playlists', files: FileItem[]) => void;
  duplicates: () => void;
}
const C = createContext<Actions>(null as any);

type ModalState =
  | { k: 'move'; files: FileItem[]; folders: Folder[] } | { k: 'copy'; files: FileItem[]; folder?: Folder }
  | { k: 'share'; file: FileItem } | { k: 'quality'; file: FileItem } | { k: 'export'; files: FileItem[] } | { k: 'tags'; files: FileItem[] }
  | { k: 'details'; id: string } | { k: 'coll'; kind: 'albums' | 'playlists'; files: FileItem[] } | { k: 'dupes' } | null;

export function ActionsProvider({ children }: { children: ReactNode }) {
  const lib = useLibrary();
  const toast = useToast();
  const dl = useDownloads();
  const dialogs = useDialogs();
  const t = useT();
  const [modal, setModal] = useState<ModalState>(null);
  const [viewer, setViewer] = useState<{ files: FileItem[]; index: number } | null>(null);
  const close = useCallback(() => setModal(null), []);
  const fail = (e: any) => toast(e.message === 'network' ? t('err.network') : e.message, 'error');

  const download = useCallback((f: FileItem) => dl.start({ name: f.name, url: `/api/files/${f.id}/content?download=1`, size: f.size_bytes, kind: 'file' }), [dl]);
  const downloadZip = useCallback((fileIds: string[], folderIds: string[] = [], name?: string) => {
    const n = name || `MYSPACE-${new Date().toISOString().slice(0, 10)}`;
    dl.start({ name: `${n}.zip`, url: '/api/downloads/zip', method: 'POST', body: { fileIds, folderIds, name: n }, kind: 'zip' });
  }, [dl]);
  const downloadFolder = useCallback((f: Folder) => dl.start({ name: `${f.name}.zip`, url: `/api/folders/${f.id}/zip`, kind: 'zip' }), [dl]);

  const rename = async (f: FileItem) => {
    const name = await dialogs.prompt({ title: t('action.rename'), label: t('common.name'), value: f.name });
    if (!name || name === f.name) return;
    try { await patch(`/api/files/${f.id}`, { name }); lib.patchFile(f.id, { name }); toast(t('toast.renamed')); } catch (e) { fail(e); }
  };
  const renameFolder = async (f: Folder) => {
    const name = await dialogs.prompt({ title: t('action.rename'), label: t('common.name'), value: f.name });
    if (!name || name === f.name) return;
    try { await patch(`/api/folders/${f.id}`, { name }); await lib.refresh(); toast(t('toast.renamed')); } catch (e) { fail(e); }
  };
  const newFolder = async (parentId: string | null) => {
    const name = await dialogs.prompt({ title: t('folder.new'), label: t('common.name'), placeholder: t('folder.placeholder'), confirm: t('common.create') });
    if (!name) return;
    try { await post('/api/folders', { name, parentId }); await lib.refresh(); toast(t('toast.folderCreated')); } catch (e) { fail(e); }
  };
  const trash = async (files: FileItem[], folders: Folder[] = []) => {
    const n = files.length + folders.length;
    const ok = await dialogs.confirm({ title: t('confirm.trashTitle'), message: t('confirm.trashMsg', { n }), confirm: t('action.trash'), danger: true });
    if (!ok) return false;
    try { await post('/api/items/trash', { fileIds: files.map((f) => f.id), folderIds: folders.map((f) => f.id) }); await lib.refresh(); toast(t('toast.trashed', { n })); return true; } catch (e) { fail(e); return false; }
  };
  const favorite = async (files: FileItem[], value?: boolean) => {
    const v = value ?? !files.every((f) => f.is_favorite);
    try {
      if (files.length === 1) { await patch(`/api/files/${files[0].id}`, { isFavorite: v }); lib.patchFile(files[0].id, { is_favorite: v }); }
      else { await post('/api/files/bulk', { fileIds: files.map((f) => f.id), action: v ? 'favorite' : 'unfavorite' }); await lib.refresh(); }
      toast(v ? t('toast.favorited') : t('toast.unfavorited'));
    } catch (e) { fail(e); }
  };
  const setPublic = async (files: FileItem[], value: boolean) => {
    try { await post('/api/files/bulk', { fileIds: files.map((f) => f.id), action: value ? 'public' : 'private' }); await lib.refresh(); toast(value ? t('share.nowPublic') : t('share.nowPrivate')); } catch (e) { fail(e); }
  };

  const doMove = async (target: string | null) => {
    if (modal?.k !== 'move') return;
    const { files, folders } = modal;
    setModal(null);
    try {
      if (files.length) await post('/api/files/bulk', { fileIds: files.map((f) => f.id), action: 'move', folderId: target });
      for (const fo of folders) await patch(`/api/folders/${fo.id}`, { parentId: target });
      await lib.refresh(); toast(t('toast.moved'));
    } catch (e) { fail(e); lib.refresh(); }
  };
  const doCopy = async (target: string | null) => {
    if (modal?.k !== 'copy') return;
    const { files, folder } = modal;
    setModal(null);
    try {
      if (folder) await post(`/api/folders/${folder.id}/copy`, { parentId: target });
      for (const f of files) await post(`/api/files/${f.id}/copy`, { folderId: target });
      await lib.refresh(); toast(t('toast.copied'));
    } catch (e) { fail(e); lib.refresh(); }
  };

  const value: Actions = {
    openViewer: (files, index) => setViewer({ files, index }),
    download, downloadZip, downloadFolder, rename, renameFolder, newFolder, trash, favorite, setPublic,
    move: (files, folders = []) => setModal({ k: 'move', files, folders }),
    copy: (files, folder) => setModal({ k: 'copy', files, folder }),
    share: (file) => setModal({ k: 'share', file }),
    tags: (files) => setModal({ k: 'tags', files }),
    exportFiles: (files) => setModal({ k: 'export', files }),
    quality: (file) => setModal({ k: 'quality', file }),
    details: (f) => setModal({ k: 'details', id: f.id }),
    addTo: (kind, files) => setModal({ k: 'coll', kind, files }),
    duplicates: () => setModal({ k: 'dupes' }),
  };

  const liveFile = (f: FileItem) => lib.fileById.get(f.id) ?? f;
  return (
    <C.Provider value={value}>
      {children}
      {viewer && (
        <MediaViewer files={viewer.files.map(liveFile)} index={viewer.index} onIndex={(i) => setViewer((v) => v && { ...v, index: i })} onClose={() => setViewer(null)}
          owner={{ onDownload: download, onQuality: value.quality, onExport: (f) => value.exportFiles([f]), onShare: value.share, onDetails: value.details }} />
      )}
      {modal?.k === 'move' && <FolderPicker open title={t('action.move')} confirmLabel={t('action.moveHere')} exclude={modal.folders.map((f) => f.id)} onClose={close} onPick={doMove} />}
      {modal?.k === 'copy' && <FolderPicker open title={t('action.copy')} confirmLabel={t('action.copyHere')} exclude={modal.folder ? [modal.folder.id] : []} onClose={close} onPick={doCopy} />}
      {modal?.k === 'share' && <ShareModal file={liveFile(modal.file)} onClose={close} />}
      {modal?.k === 'quality' && <QualityModal file={modal.file} onClose={close} />}
      {modal?.k === 'export' && <ExportModal files={modal.files} onClose={close} />}
      {modal?.k === 'tags' && <TagsModal files={modal.files} onClose={close} />}
      {modal?.k === 'details' && <DetailsDrawer fileId={modal.id} onClose={close} />}
      {modal?.k === 'coll' && <CollectionModal kind={modal.kind} files={modal.files} onClose={close} />}
      {modal?.k === 'dupes' && <DuplicatesModal onClose={close} />}
    </C.Provider>
  );
}
export const useActions = () => useContext(C);
