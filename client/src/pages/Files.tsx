import { useMemo } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { FolderOpen, ChevronLeft, ChevronRight, Home, FolderArchive, FolderPlus, Pencil } from 'lucide-react';
import { useLibrary } from '../context/Library';
import { useActions } from '../context/Actions';
import { usePrefs } from '../lib/i18n';
import { FileBrowser } from '../components/FileBrowser';
import { PageHeader } from '../components/Layout';
import { Button, Spinner } from '../components/ui';

export function FilesPage() {
  const { files, folders, folderById, loaded } = useLibrary();
  const a = useActions();
  const { t, dir } = usePrefs();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const folderId = params.get('folder');
  const folder = folderId ? folderById.get(folderId) : null;
  const crumbs = useMemo(() => {
    const out: { id: string; name: string }[] = [];
    for (let id = folderId; id; id = folderById.get(id)?.parent_id ?? null) { const f = folderById.get(id); if (!f) break; out.unshift({ id, name: f.name }); }
    return out;
  }, [folderId, folderById]);
  const Chevron = dir === 'rtl' ? ChevronLeft : ChevronRight;
  if (!loaded) return <div className="py-24 flex justify-center"><Spinner /></div>;
  if (folderId && !folder) return <Navigate to="/files" replace />;
  const here = files.filter((f) => f.folder_id === (folderId ?? null));
  const sub = folders.filter((f) => f.parent_id === (folderId ?? null));

  return (
    <>
      <PageHeader icon={<FolderOpen className="size-5" />} title={folder ? folder.name : t('nav.files')} desc={t('files.desc')}
        actions={<>
          {folder && <Button variant="ghost" icon={<Pencil className="size-4" />} onClick={() => a.renameFolder(folder)}>{t('action.rename')}</Button>}
          {folder && <Button variant="ghost" icon={<FolderArchive className="size-4" />} onClick={() => a.downloadFolder(folder)}>{t('action.downloadZip')}</Button>}
        </>} />
      <nav className="flex items-center gap-1 text-sm mb-4 flex-wrap">
        <button onClick={() => nav('/files')} className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-elevated ${!folderId ? 'text-fg font-semibold' : 'text-muted'}`}><Home className="size-4" />{t('nav.files')}</button>
        {crumbs.map((c, i) => (
          <span key={c.id} className="inline-flex items-center gap-1"><Chevron className="size-3.5 text-faint" />
            <button onClick={() => nav(`/files?folder=${c.id}`)} className={`px-2.5 py-1.5 rounded-lg hover:bg-elevated ${i === crumbs.length - 1 ? 'text-fg font-semibold' : 'text-muted'}`} dir="auto">{c.name}</button>
          </span>
        ))}
      </nav>
      <FileBrowser files={here} folders={sub} onOpenFolder={(f) => nav(`/files?folder=${f.id}`)} uploadFolderId={folderId} allowUpload allowNewFolder storageKey="files"
        empty={{ icon: <FolderOpen className="size-7" />, title: folder ? t('files.emptyFolder') : t('files.empty'), desc: t('files.emptyDesc') }} />
    </>
  );
}
