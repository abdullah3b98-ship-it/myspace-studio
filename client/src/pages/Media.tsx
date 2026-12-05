import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Image, Film, Music, FileImage, FileText, Images, ListMusic, Plus, Play, Shuffle, Trash2, Pencil, Globe, Lock, Copy, FolderArchive, ArrowUp, ArrowDown, X, ImageIcon, FileArchive, ArrowLeft, ArrowRight,
} from 'lucide-react';
import { useLibrary } from '../context/Library';
import { useActions } from '../context/Actions';
import { usePlayer, trackFromFile } from '../context/Player';
import { useToast } from '../context/Toast';
import { useDownloads } from '../context/Downloads';
import { useJobs } from '../context/Jobs';
import { useDialogs } from '../components/Dialogs';
import { usePrefs } from '../lib/i18n';
import { post, patch, del, put } from '../lib/api';
import { copyText, formatBytes, formatDuration } from '../lib/format';
import { FileBrowser } from '../components/FileBrowser';
import { PageHeader } from '../components/Layout';
import { FileThumb } from '../components/FileThumb';
import { Button, Segmented, Spinner, EmptyState, Card, IconButton, Badge, Toggle } from '../components/ui';
import type { Category } from '../lib/types';

function useLoaded() { const { loaded } = useLibrary(); return loaded; }

export function CategoryPage({ kind }: { kind: 'photos' | 'videos' | 'audio' | 'gifs' | 'documents' }) {
  const { files } = useLibrary();
  const { t } = usePrefs();
  const player = usePlayer();
  const loaded = useLoaded();
  const [tab, setTab] = useState<'files' | 'albums' | 'playlists'>('files');
  const cfg: Record<string, { cats: Category[]; icon: any; title: string; desc: string }> = {
    photos: { cats: ['image'], icon: Image, title: t('nav.photos'), desc: t('page.photosDesc') },
    videos: { cats: ['video'], icon: Film, title: t('nav.videos'), desc: t('page.videosDesc') },
    audio: { cats: ['audio'], icon: Music, title: t('nav.audio'), desc: t('page.audioDesc') },
    gifs: { cats: ['gif'], icon: FileImage, title: t('nav.gifs'), desc: t('page.gifsDesc') },
    documents: { cats: ['pdf', 'document', 'archive', 'project', 'other'], icon: FileText, title: t('nav.documents'), desc: t('page.documentsDesc') },
  };
  const c = cfg[kind];
  const list = useMemo(() => files.filter((f) => c.cats.includes(f.category)), [files, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!loaded) return <div className="py-24 flex justify-center"><Spinner /></div>;
  const Icon = c.icon;
  const tabs = kind === 'photos' ? [{ value: 'files' as const, label: <><Image className="size-4" />{t('nav.photos')}</> }, { value: 'albums' as const, label: <><Images className="size-4" />{t('albums.title')}</> }]
    : kind === 'audio' ? [{ value: 'files' as const, label: <><Music className="size-4" />{t('audio.tracks')}</> }, { value: 'playlists' as const, label: <><ListMusic className="size-4" />{t('playlists.title')}</> }] : null;

  return (
    <>
      <PageHeader icon={<Icon className="size-5" />} title={c.title} desc={c.desc}
        actions={<>
          {tabs && <Segmented value={tab} onChange={setTab} options={tabs} />}
          {kind === 'audio' && tab === 'files' && list.length > 0 && <Button variant="primary" icon={<Play className="size-4 fill-white" />} onClick={() => player.playQueue(list.map(trackFromFile))}>{t('audio.playAll')}</Button>}
        </>} />
      {tab === 'albums' ? <AlbumsManager /> : tab === 'playlists' ? <PlaylistsManager /> : (
        <FileBrowser files={list} allowUpload categories={c.cats} storageKey={kind} defaultView={kind === 'documents' || kind === 'audio' ? 'list' : 'grid'}
          empty={{ icon: <Icon className="size-7" />, title: t('page.empty', { what: c.title }), desc: t('page.emptyDesc') }}
          extraFileActions={kind === 'audio' ? (f) => [{ label: t('player.play'), icon: <Play />, onClick: () => player.playQueue(list.map(trackFromFile), list.indexOf(f)) }] : undefined} />
      )}
    </>
  );
}

// ---------------- Albums ----------------
export function AlbumsManager() {
  const { albums, fileById, refresh } = useLibrary();
  const { t } = usePrefs();
  const dialogs = useDialogs();
  const toast = useToast();
  const nav = useNavigate();
  const create = async () => {
    const title = await dialogs.prompt({ title: t('coll.newAlbum'), label: t('albums.name'), confirm: t('common.create') });
    if (!title) return;
    try { const r = await post('/api/albums', { title }); await refresh(); nav(`/photos/albums/${r.item.id}`); } catch (e: any) { toast(e.message, 'error'); }
  };
  return (
    <div>
      <div className="flex justify-end mb-4"><Button variant="primary" icon={<Plus className="size-4" />} onClick={create}>{t('coll.newAlbum')}</Button></div>
      {albums.length === 0 ? <EmptyState icon={<Images className="size-7" />} title={t('albums.empty')} desc={t('albums.emptyDesc')} /> : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {albums.map((al) => {
            const coverId = al.cover_file_id ?? al.file_ids.find((id) => fileById.get(id)?.has_thumb);
            const cover = coverId ? fileById.get(coverId) : undefined;
            return (
              <button key={al.id} onClick={() => nav(`/photos/albums/${al.id}`)} className="text-start rounded-2xl border border-line bg-card overflow-hidden hover:border-brand/50 hover:-translate-y-0.5 transition anim-in">
                <div className="aspect-square bg-elevated relative">
                  {cover ? <FileThumb file={{ ...cover, category: 'image' }} /> : <div className="size-full flex items-center justify-center"><ImageIcon className="size-10 text-faint" /></div>}
                  {al.is_public && <span className="absolute top-2 end-2 size-7 rounded-lg bg-black/50 flex items-center justify-center"><Globe className="size-3.5 text-emerald-400" /></span>}
                </div>
                <div className="p-3"><p className="font-semibold text-sm truncate" dir="auto">{al.title}</p><p className="text-xs text-faint">{t('albums.count', { n: al.file_ids.length })}</p></div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function AlbumPage() {
  const { id } = useParams();
  const { albums, fileById, refresh, loaded } = useLibrary();
  const { t, dir } = usePrefs();
  const dialogs = useDialogs();
  const toast = useToast();
  const nav = useNavigate();
  const dl = useDownloads();
  const jobs = useJobs();
  const al = albums.find((x) => x.id === id);
  if (!loaded) return <div className="py-24 flex justify-center"><Spinner /></div>;
  if (!al) return <EmptyState icon={<Images className="size-7" />} title={t('albums.notFound')} action={<Button onClick={() => nav('/photos')}>{t('common.back')}</Button>} />;
  const items = al.file_ids.map((fid) => fileById.get(fid)).filter(Boolean) as any[];
  const publicUrl = `${location.origin}/a/${al.share_token}`;
  const upd = async (body: any, msg?: string) => { try { await patch(`/api/albums/${al.id}`, body); await refresh(); if (msg) toast(msg); } catch (e: any) { toast(e.message, 'error'); } };
  const Back = dir === 'rtl' ? ArrowRight : ArrowLeft;
  return (
    <>
      <button onClick={() => nav('/photos')} className="text-sm text-muted hover:text-fg inline-flex items-center gap-1.5 mb-3"><Back className="size-4" />{t('albums.title')}</button>
      <PageHeader icon={<Images className="size-5" />} title={al.title} desc={al.description || t('albums.count', { n: items.length })}
        actions={<>
          <Button variant="ghost" icon={<Pencil className="size-4" />} onClick={async () => { const v = await dialogs.prompt({ title: t('action.rename'), value: al.title }); if (v) upd({ title: v }); }}>{t('action.rename')}</Button>
          <Button variant="ghost" icon={<FileText className="size-4" />} onClick={async () => { const v = await dialogs.prompt({ title: t('albums.description'), value: al.description || ' ' }); if (v !== null) upd({ description: v.trim() }); }}>{t('albums.description')}</Button>
          <Button variant="ghost" icon={<FolderArchive className="size-4" />} disabled={!items.length} onClick={() => dl.start({ name: `${al.title}.zip`, url: `/api/albums/${al.id}/zip`, kind: 'zip' })}>{t('action.downloadZip')}</Button>
          <Button variant="ghost" icon={<FileArchive className="size-4" />} disabled={!items.length} onClick={async () => { try { await post('/api/exports/zip', { albumId: al.id }); jobs.track(); toast(t('export.started')); } catch (e: any) { toast(e.message, 'error'); } }}>{t('albums.exportZip')}</Button>
          <Button variant="ghost" className="text-red-400" icon={<Trash2 className="size-4" />} onClick={async () => { if (await dialogs.confirm({ title: t('albums.delete'), message: t('albums.deleteMsg'), danger: true, confirm: t('common.delete') })) { await del(`/api/albums/${al.id}`); await refresh(); nav('/photos'); } }}>{t('common.delete')}</Button>
        </>} />
      <Card className="p-4 mb-5">
        <Toggle checked={al.is_public} onChange={(v) => upd({ isPublic: v }, v ? t('albums.nowPublic') : t('albums.nowPrivate'))} label={al.is_public ? t('albums.public') : t('albums.private')} desc={al.is_public ? t('albums.publicDesc') : t('albums.privateDesc')} />
        {al.is_public && (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-elevated/60 p-2">
            <code className="flex-1 text-xs truncate px-2" dir="ltr">{publicUrl}</code>
            <Button size="sm" variant="outline" icon={<Copy className="size-4" />} onClick={() => copyText(publicUrl).then(() => toast(t('common.copied')))}>{t('common.copy')}</Button>
          </div>
        )}
      </Card>
      <FileBrowser files={items} storageKey="album" empty={{ icon: <Images className="size-7" />, title: t('albums.noItems'), desc: t('albums.noItemsDesc') }}
        extraFileActions={(f) => [
          { label: t('albums.setCover'), icon: <ImageIcon />, onClick: () => upd({ coverFileId: f.id }, t('albums.coverSet')) },
          { label: t('albums.remove'), icon: <X />, onClick: async () => { await post(`/api/albums/${al.id}/items/remove`, { fileIds: [f.id] }); await refresh(); } },
        ]} />
    </>
  );
}

// ---------------- Playlists ----------------
export function PlaylistsManager() {
  const { playlists, fileById, refresh } = useLibrary();
  const { t } = usePrefs();
  const dialogs = useDialogs();
  const toast = useToast();
  const player = usePlayer();
  const [open, setOpen] = useState<string | null>(null);
  const create = async () => {
    const title = await dialogs.prompt({ title: t('coll.newPlaylist'), label: t('albums.name'), confirm: t('common.create') });
    if (!title) return;
    try { const r = await post('/api/playlists', { title }); await refresh(); setOpen(r.item.id); } catch (e: any) { toast(e.message, 'error'); }
  };
  const pl = playlists.find((p) => p.id === open);
  if (pl) {
    const items = pl.file_ids.map((id) => fileById.get(id)).filter(Boolean) as any[];
    const tracks = items.map(trackFromFile);
    const reorder = async (from: number, to: number) => {
      const ids = [...pl.file_ids]; const [m] = ids.splice(from, 1); ids.splice(to, 0, m);
      try { await put(`/api/playlists/${pl.id}/order`, { fileIds: ids }); await refresh(); } catch (e: any) { toast(e.message, 'error'); }
    };
    const total = items.reduce((s, f) => s + (f.duration_seconds || 0), 0);
    return (
      <div className="anim-in">
        <div className="rounded-3xl border border-line p-5 sm:p-6 mb-5 flex flex-wrap items-end gap-5" style={{ background: 'linear-gradient(135deg, rgb(236 72 153 / .15), rgb(139 92 246 / .15))' }}>
          <div className="size-28 rounded-2xl grad flex items-center justify-center shadow-xl"><ListMusic className="size-12 text-white" /></div>
          <div className="flex-1 min-w-0">
            <button onClick={() => setOpen(null)} className="text-xs text-muted hover:text-fg">{t('playlists.title')}</button>
            <h2 className="text-2xl font-extrabold truncate" dir="auto">{pl.title}</h2>
            <p className="text-sm text-muted">{t('playlists.count', { n: items.length })} · {formatDuration(total)}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon={<Play className="size-4 fill-white" />} disabled={!items.length} onClick={() => player.playQueue(tracks)}>{t('audio.playAll')}</Button>
            <Button variant="outline" icon={<Shuffle className="size-4" />} disabled={!items.length} onClick={() => { if (!player.shuffle) player.toggleShuffle(); player.playQueue(tracks, Math.floor(Math.random() * tracks.length)); }}>{t('player.shuffle')}</Button>
            <IconButton label={t('action.rename')} onClick={async () => { const v = await dialogs.prompt({ title: t('action.rename'), value: pl.title }); if (v) { await patch(`/api/playlists/${pl.id}`, { title: v }); refresh(); } }}><Pencil className="size-4" /></IconButton>
            <IconButton label={t('common.delete')} onClick={async () => { if (await dialogs.confirm({ title: t('playlists.delete'), danger: true, confirm: t('common.delete') })) { await del(`/api/playlists/${pl.id}`); setOpen(null); refresh(); } }}><Trash2 className="size-4 text-red-400" /></IconButton>
          </div>
        </div>
        {items.length === 0 ? <EmptyState icon={<Music className="size-7" />} title={t('playlists.noItems')} desc={t('playlists.noItemsDesc')} /> : (
          <Card className="divide-y divide-line overflow-hidden">
            {items.map((f, i) => {
              const playingNow = player.current?.id === f.id;
              return (
                <div key={f.id} className={`flex items-center gap-3 px-4 py-2.5 hover:bg-elevated/60 ${playingNow ? 'bg-brand/10' : ''}`}>
                  <span className="w-6 text-center text-xs text-faint tabular-nums">{i + 1}</span>
                  <button onClick={() => player.playQueue(tracks, i)} className="size-10 rounded-lg overflow-hidden bg-elevated shrink-0 relative group">
                    <FileThumb file={f} preview />
                    <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center"><Play className="size-4 text-white fill-white" /></span>
                  </button>
                  <div className="flex-1 min-w-0"><p className={`text-sm truncate ${playingNow ? 'text-brand font-semibold' : ''}`} dir="auto">{f.name}</p><p className="text-xs text-faint">{formatBytes(f.size_bytes)}</p></div>
                  <span className="text-xs text-muted tabular-nums" dir="ltr">{formatDuration(f.duration_seconds)}</span>
                  <IconButton label={t('playlists.up')} disabled={i === 0} onClick={() => reorder(i, i - 1)}><ArrowUp className="size-4" /></IconButton>
                  <IconButton label={t('playlists.down')} disabled={i === items.length - 1} onClick={() => reorder(i, i + 1)}><ArrowDown className="size-4" /></IconButton>
                  <IconButton label={t('albums.remove')} onClick={async () => { await post(`/api/playlists/${pl.id}/items/remove`, { fileIds: [f.id] }); refresh(); }}><X className="size-4" /></IconButton>
                </div>
              );
            })}
          </Card>
        )}
      </div>
    );
  }
  return (
    <div>
      <div className="flex justify-end mb-4"><Button variant="primary" icon={<Plus className="size-4" />} onClick={create}>{t('coll.newPlaylist')}</Button></div>
      {playlists.length === 0 ? <EmptyState icon={<ListMusic className="size-7" />} title={t('playlists.empty')} desc={t('playlists.emptyDesc')} /> : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {playlists.map((p) => (
            <button key={p.id} onClick={() => setOpen(p.id)} className="text-start rounded-2xl border border-line bg-card p-4 hover:border-brand/50 hover:-translate-y-0.5 transition anim-in">
              <div className="aspect-square rounded-xl grad flex items-center justify-center mb-3"><ListMusic className="size-12 text-white/90" /></div>
              <p className="font-semibold text-sm truncate" dir="auto">{p.title}</p>
              <p className="text-xs text-faint">{t('playlists.count', { n: p.file_ids.length })}{p.is_public ? <Badge color="#22c55e" className="ms-2"><Globe className="size-3" /></Badge> : <Lock className="inline size-3 ms-2" />}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
