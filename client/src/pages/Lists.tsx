import { useEffect, useMemo, useState } from 'react';
import { Star, Share2, Trash2, RotateCcw, Folder as FolderIcon, Globe, Link2, Eye, Download, Copy, Lock, Images } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLibrary } from '../context/Library';
import { useActions } from '../context/Actions';
import { useToast } from '../context/Toast';
import { useAuth } from '../context/Auth';
import { useDialogs } from '../components/Dialogs';
import { usePrefs } from '../lib/i18n';
import { get, post, patch } from '../lib/api';
import { copyText, formatBytes, formatDate, timeAgo } from '../lib/format';
import { FileBrowser } from '../components/FileBrowser';
import { PageHeader } from '../components/Layout';
import { FileThumb } from '../components/FileThumb';
import { Button, Spinner, EmptyState, Card, Badge, IconButton, Segmented } from '../components/ui';
import type { FileItem, Folder } from '../lib/types';

export function FavoritesPage() {
  const { files, loaded } = useLibrary();
  const { t } = usePrefs();
  const favs = useMemo(() => files.filter((f) => f.is_favorite), [files]);
  if (!loaded) return <div className="py-24 flex justify-center"><Spinner /></div>;
  return (
    <>
      <PageHeader icon={<Star className="size-5" />} title={t('nav.favorites')} desc={t('page.favoritesDesc')} />
      <FileBrowser files={favs} storageKey="favorites" empty={{ icon: <Star className="size-7" />, title: t('page.noFavorites'), desc: t('page.noFavoritesDesc') }} />
    </>
  );
}

export function SharedPage() {
  const { files, shares, albums, fileById, loaded, refresh } = useLibrary();
  const { user } = useAuth();
  const a = useActions();
  const toast = useToast();
  const { t, lang } = usePrefs();
  const [tab, setTab] = useState<'links' | 'public'>('links');
  const publicFiles = useMemo(() => files.filter((f) => f.is_public), [files]);
  if (!loaded) return <div className="py-24 flex justify-center"><Spinner /></div>;
  const profileUrl = `${location.origin}/u/${user?.username}`;
  const publicAlbums = albums.filter((x) => x.is_public);
  return (
    <>
      <PageHeader icon={<Share2 className="size-5" />} title={t('nav.shared')} desc={t('page.sharedDesc')}
        actions={<Segmented value={tab} onChange={setTab} options={[{ value: 'links', label: <><Link2 className="size-4" />{t('shared.links')} ({shares.length})</> }, { value: 'public', label: <><Globe className="size-4" />{t('shared.public')} ({publicFiles.length})</> }]} />} />
      <Card className="p-4 mb-5 flex flex-wrap items-center gap-3">
        <Globe className="size-5 text-emerald-400" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold">{t('shared.profile')} {user?.is_public_profile ? <Badge color="#22c55e">{t('share.active')}</Badge> : <Badge color="#64748b"><Lock className="size-3" />{t('common.private')}</Badge>}</p>
          <code className="text-xs text-muted truncate block" dir="ltr">{profileUrl}</code>
        </div>
        <Button size="sm" variant="outline" icon={<Copy className="size-4" />} onClick={() => copyText(profileUrl).then(() => toast(t('common.copied')))}>{t('common.copy')}</Button>
        <Link to={`/u/${user?.username}`}><Button size="sm" variant="ghost" icon={<Eye className="size-4" />}>{t('shared.viewProfile')}</Button></Link>
        {publicAlbums.length > 0 && <span className="text-xs text-faint w-full flex items-center gap-1.5"><Images className="size-3.5" />{t('shared.publicAlbums', { n: publicAlbums.length })}</span>}
      </Card>
      {tab === 'public' ? (
        <FileBrowser files={publicFiles} storageKey="shared-public" empty={{ icon: <Globe className="size-7" />, title: t('shared.noPublic'), desc: t('shared.noPublicDesc') }} />
      ) : shares.length === 0 ? (
        <EmptyState icon={<Link2 className="size-7" />} title={t('shared.noLinks')} desc={t('shared.noLinksDesc')} />
      ) : (
        <Card className="divide-y divide-line overflow-hidden">
          {shares.map((s) => {
            const f = fileById.get(s.file_id);
            if (!f) return null;
            const url = `${location.origin}/s/${s.token}`;
            const expired = s.expires_at && new Date(s.expires_at) < new Date();
            return (
              <div key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <button onClick={() => a.openViewer([f], 0)} className="size-12 rounded-xl overflow-hidden bg-elevated shrink-0"><FileThumb file={f} /></button>
                <div className="flex-1 min-w-[180px]">
                  <p className="text-sm font-semibold truncate" dir="auto">{f.name}</p>
                  <code className={`text-xs truncate block ${s.is_active && !expired ? 'text-muted' : 'text-faint line-through'}`} dir="ltr">{url}</code>
                  <p className="text-[11px] text-faint flex flex-wrap gap-3 mt-0.5"><span className="inline-flex items-center gap-1"><Eye className="size-3" />{s.view_count}</span><span className="inline-flex items-center gap-1"><Download className="size-3" />{s.download_count}</span><span>{timeAgo(s.created_at, lang)}</span>{s.expires_at && <span>{expired ? t('share.expired') : t('share.expiresOn', { d: formatDate(s.expires_at, lang) })}</span>}</p>
                </div>
                {s.is_active ? <Badge color="#22c55e">{t('share.active')}</Badge> : <Badge color="#ef4444">{t('share.revoked')}</Badge>}
                <IconButton label={t('common.copy')} onClick={() => copyText(url).then(() => toast(t('common.copied')))}><Copy className="size-4" /></IconButton>
                <Button size="sm" variant="outline" onClick={async () => { try { await patch(`/api/shares/${s.id}`, { isActive: !s.is_active }); await refresh(); toast(s.is_active ? t('share.revokedToast') : t('share.enabledToast')); } catch (e: any) { toast(e.message, 'error'); } }}>{s.is_active ? t('share.revoke') : t('share.enable')}</Button>
                <Button size="sm" variant="ghost" onClick={() => a.share(f)}>{t('common.manage')}</Button>
              </div>
            );
          })}
        </Card>
      )}
    </>
  );
}

export function TrashPage() {
  const { refresh: refreshLib } = useLibrary();
  const { t, lang } = usePrefs();
  const toast = useToast();
  const dialogs = useDialogs();
  const [data, setData] = useState<{ files: FileItem[]; folders: Folder[] } | null>(null);
  const load = () => get('/api/trash').then(setData).catch((e) => toast(e.message, 'error'));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (url: string, body: any, msg: string) => { try { await post(url, body); toast(msg); await load(); await refreshLib(); } catch (e: any) { toast(e.message, 'error'); } };
  const total = (data?.files.length ?? 0) + (data?.folders.length ?? 0);
  const size = data?.files.reduce((s, f) => s + f.size_bytes, 0) ?? 0;
  return (
    <>
      <PageHeader icon={<Trash2 className="size-5" />} title={t('nav.trash')} desc={t('page.trashDesc')}
        actions={total > 0 && <>
          <Button variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => act('/api/items/restore', { fileIds: data!.files.map((f) => f.id), folderIds: data!.folders.map((f) => f.id) }, t('trash.restoredAll'))}>{t('trash.restoreAll')}</Button>
          <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={async () => { if (await dialogs.confirm({ title: t('trash.emptyTitle'), message: t('trash.emptyMsg', { n: total, size: formatBytes(size) }), danger: true, confirm: t('trash.empty') })) act('/api/trash/empty', {}, t('trash.emptied')); }}>{t('trash.empty')}</Button>
        </>} />
      {!data ? <div className="py-24 flex justify-center"><Spinner /></div> : total === 0 ? (
        <EmptyState icon={<Trash2 className="size-7" />} title={t('trash.isEmpty')} desc={t('trash.isEmptyDesc')} />
      ) : (
        <Card className="divide-y divide-line overflow-hidden">
          {data.folders.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="size-11 rounded-xl bg-elevated flex items-center justify-center"><FolderIcon className="size-5" style={{ color: f.color }} /></div>
              <div className="flex-1 min-w-[160px]"><p className="text-sm font-semibold truncate" dir="auto">{f.name}</p><p className="text-xs text-faint">{t('common.folder')} · {t('trash.deletedAgo', { t: timeAgo(f.deleted_at!, lang) })}</p></div>
              <Button size="sm" variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => act('/api/items/restore', { folderIds: [f.id] }, t('trash.restored'))}>{t('trash.restore')}</Button>
              <Button size="sm" variant="ghost" className="text-red-400" icon={<Trash2 className="size-4" />} onClick={async () => { if (await dialogs.confirm({ title: t('trash.purgeTitle'), message: t('trash.purgeMsg'), danger: true, confirm: t('trash.purge') })) act('/api/items/purge', { folderIds: [f.id] }, t('trash.purged')); }}>{t('trash.purge')}</Button>
            </div>
          ))}
          {data.files.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="size-11 rounded-xl overflow-hidden bg-elevated shrink-0"><FileThumb file={f} /></div>
              <div className="flex-1 min-w-[160px]"><p className="text-sm font-semibold truncate" dir="auto">{f.name}</p><p className="text-xs text-faint">{formatBytes(f.size_bytes)} · {t('trash.deletedAgo', { t: timeAgo(f.deleted_at!, lang) })}</p></div>
              <Button size="sm" variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => act('/api/items/restore', { fileIds: [f.id] }, t('trash.restored'))}>{t('trash.restore')}</Button>
              <Button size="sm" variant="ghost" className="text-red-400" icon={<Trash2 className="size-4" />} onClick={async () => { if (await dialogs.confirm({ title: t('trash.purgeTitle'), message: t('trash.purgeMsg'), danger: true, confirm: t('trash.purge') })) act('/api/items/purge', { fileIds: [f.id] }, t('trash.purged')); }}>{t('trash.purge')}</Button>
            </div>
          ))}
        </Card>
      )}
    </>
  );
}
