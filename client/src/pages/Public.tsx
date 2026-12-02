import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download, Images, Calendar, AlertTriangle, UserCircle2, Lock, Grid3x3 } from 'lucide-react';
import { get } from '../lib/api';
import { usePrefs } from '../lib/i18n';
import { formatBytes, formatDate, formatDuration } from '../lib/format';
import { Logo } from '../components/Logo';
import { Avatar } from '../components/Avatar';
import { FileThumb } from '../components/FileThumb';
import { MediaViewer, type ViewerUrls } from '../components/MediaViewer';
import { Button, Spinner, EmptyState, Card } from '../components/ui';
import { useAuth } from '../context/Auth';
import type { FileItem } from '../lib/types';

function PublicShell({ children }: { children: ReactNode }) {
  const { t, lang, setLang } = usePrefs();
  const { user } = useAuth();
  return (
    <div className="min-h-full flex flex-col">
      <header className="h-16 border-b border-line glass sticky top-0 z-20 flex items-center gap-3 px-4 sm:px-8">
        <Link to="/"><Logo /></Link>
        <div className="flex-1" />
        <button onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} className="text-sm text-muted hover:text-fg px-2">{lang === 'ar' ? 'EN' : 'ع'}</button>
        <Link to={user ? '/dashboard' : '/signup'}><Button size="sm" variant="primary">{user ? t('nav.dashboard') : t('landing.cta')}</Button></Link>
      </header>
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-8">{children}</main>
      <footer className="py-6 text-center text-xs text-faint">MYSPACE STUDIO</footer>
    </div>
  );
}

function ErrorView({ msg }: { msg: string }) {
  const { t } = usePrefs();
  return <EmptyState icon={<AlertTriangle className="size-7" />} title={t('public.unavailable')} desc={msg} action={<Link to="/"><Button>{t('public.home')}</Button></Link>} />;
}

function Gallery({ files, urls, canDownload = true }: { files: FileItem[]; urls: ViewerUrls; canDownload?: boolean }) {
  const [idx, setIdx] = useState<number | null>(null);
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {files.map((f, i) => (
          <button key={f.id} onClick={() => setIdx(i)} className="text-start rounded-2xl border border-line bg-card overflow-hidden hover:border-brand/50 transition anim-in">
            <div className="aspect-[4/3] bg-elevated"><FileThumb file={f} src={urls.thumb(f)} /></div>
            <div className="p-2.5"><p className="text-xs font-semibold truncate" dir="auto">{f.name}</p><p className="text-[11px] text-faint">{formatBytes(f.size_bytes)}{f.duration_seconds ? ` · ${formatDuration(f.duration_seconds)}` : ''}</p></div>
          </button>
        ))}
      </div>
      {idx !== null && <MediaViewer files={files} index={idx} onIndex={setIdx} onClose={() => setIdx(null)} urls={urls} canDownload={canDownload} />}
    </>
  );
}

const fill = (f: any): FileItem => ({ tag_ids: [], notes: '', is_favorite: false, is_public: true, is_deleted: false, deleted_at: null, folder_id: null, user_id: '', original_name: f.name, sha256_hash: null, bitrate: null, fps: null, updated_at: f.created_at, ...f });

export function PublicProfile() {
  const { username } = useParams();
  const { t, lang } = usePrefs();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => { get(`/api/public/profile/${username}`).then(setD).catch((e) => setErr(e.message)); }, [username]);
  const urls: ViewerUrls = { content: (f) => `/api/public/files/${f.id}/content`, download: (f) => `/api/public/files/${f.id}/content?download=1`, thumb: (f) => (f.has_thumb ? `/api/public/files/${f.id}/thumb` : null) };
  return (
    <PublicShell>
      {err ? <ErrorView msg={t('public.profilePrivate')} /> : !d ? <div className="py-24 flex justify-center"><Spinner /></div> : (
        <div className="space-y-8">
          <div className="relative overflow-hidden rounded-3xl border border-line p-6 sm:p-10 flex flex-col sm:flex-row items-center sm:items-end gap-5 text-center sm:text-start anim-in" style={{ background: 'linear-gradient(135deg, rgb(59 130 246 / .18), rgb(139 92 246 / .18))' }}>
            <Avatar user={d.profile} size={104} />
            <div className="flex-1 min-w-0">
              <h1 className="text-2xl sm:text-3xl font-extrabold">{d.profile.display_name}</h1>
              <p className="text-muted" dir="ltr">@{d.profile.username}</p>
              {d.profile.bio && <p className="text-sm mt-3 max-w-2xl whitespace-pre-wrap">{d.profile.bio}</p>}
              <p className="text-xs text-faint mt-3 flex items-center gap-1.5 justify-center sm:justify-start"><Calendar className="size-3.5" />{t('public.joined', { d: formatDate(d.profile.created_at, lang) })}</p>
            </div>
            <div className="flex gap-6 text-center">
              <div><p className="text-2xl font-extrabold">{d.files.length}</p><p className="text-xs text-muted">{t('public.files')}</p></div>
              <div><p className="text-2xl font-extrabold">{d.albums.length}</p><p className="text-xs text-muted">{t('albums.title')}</p></div>
            </div>
          </div>
          {d.albums.length > 0 && (
            <section>
              <h2 className="font-bold text-lg mb-3 flex items-center gap-2"><Images className="size-5 text-brand" />{t('albums.title')}</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {d.albums.map((a: any) => (
                  <Link key={a.id} to={`/a/${a.share_token}`} className="rounded-2xl border border-line bg-card overflow-hidden hover:border-brand/50 transition">
                    <div className="aspect-square bg-elevated">{a.cover_id ? <img src={`/api/public/album/${a.share_token}/files/${a.cover_id}/thumb`} alt="" className="size-full object-cover" onError={(e) => (e.currentTarget.style.display = 'none')} /> : <div className="size-full flex items-center justify-center"><Images className="size-10 text-faint" /></div>}</div>
                    <div className="p-3"><p className="font-semibold text-sm truncate">{a.title}</p><p className="text-xs text-faint">{t('albums.count', { n: a.count })}</p></div>
                  </Link>
                ))}
              </div>
            </section>
          )}
          <section>
            <h2 className="font-bold text-lg mb-3 flex items-center gap-2"><Grid3x3 className="size-5 text-brand" />{t('public.publicFiles')}</h2>
            {d.files.length === 0 ? <EmptyState icon={<Lock className="size-7" />} title={t('public.noFiles')} /> : <Gallery files={d.files.map(fill)} urls={urls} />}
          </section>
        </div>
      )}
    </PublicShell>
  );
}

export function PublicShare() {
  const { token } = useParams();
  const { t, lang } = usePrefs();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState(false);
  useEffect(() => { get(`/api/public/share/${token}`).then(setD).catch((e) => setErr(e.message)); }, [token]);
  const base = `/api/public/share/${token}`;
  const f = d ? fill({ id: token, ...d.file }) : null;
  const urls: ViewerUrls = { content: () => `${base}/content`, download: () => `${base}/content?download=1`, thumb: () => (d?.file.has_thumb ? `${base}/thumb` : null) };
  return (
    <PublicShell>
      {err ? <ErrorView msg={err} /> : !d || !f ? <div className="py-24 flex justify-center"><Spinner /></div> : (
        <div className="max-w-3xl mx-auto anim-in">
          <Card className="overflow-hidden">
            <button onClick={() => setView(true)} className="block w-full aspect-video bg-elevated">
              {f.category === 'video' ? <video src={urls.content(f)} controls playsInline poster={urls.thumb(f) ?? undefined} className="size-full bg-black" onClick={(e) => e.stopPropagation()} />
                : f.category === 'audio' ? <div className="size-full flex flex-col items-center justify-center gap-4 p-6" onClick={(e) => e.stopPropagation()}><FileThumb file={f} src={urls.thumb(f)} big /><audio src={urls.content(f)} controls className="w-full max-w-md" /></div>
                : <FileThumb file={f} src={f.category === 'image' || f.category === 'gif' ? urls.content(f) : urls.thumb(f)} big />}
            </button>
            <div className="p-5 sm:p-6 flex flex-wrap items-center gap-4">
              <div className="flex-1 min-w-0">
                <h1 className="text-lg font-bold break-words" dir="auto">{f.name}</h1>
                <p className="text-sm text-muted mt-1">{formatBytes(f.size_bytes)}{f.width ? ` · ${f.width}×${f.height}` : ''}{f.duration_seconds ? ` · ${formatDuration(f.duration_seconds)}` : ''}</p>
                <p className="text-xs text-faint mt-2 flex items-center gap-1.5"><UserCircle2 className="size-3.5" />{t('public.sharedBy')} <Link to={`/u/${d.owner.username}`} className="text-brand">{d.owner.display_name}</Link>{d.expires_at && ` · ${t('share.expiresOn', { d: formatDate(d.expires_at, lang) })}`}</p>
              </div>
              <Button variant="outline" onClick={() => setView(true)}>{t('action.open')}</Button>
              {d.allow_download ? <a href={urls.download(f)}><Button variant="primary" icon={<Download className="size-4" />}>{t('common.download')}</Button></a> : <span className="text-xs text-faint">{t('share.viewOnly')}</span>}
            </div>
          </Card>
          {view && <MediaViewer files={[f]} index={0} onIndex={() => {}} onClose={() => setView(false)} urls={urls} canDownload={d.allow_download} />}
        </div>
      )}
    </PublicShell>
  );
}

export function PublicAlbum() {
  const { token } = useParams();
  const { t } = usePrefs();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => { get(`/api/public/album/${token}`).then(setD).catch((e) => setErr(e.message)); }, [token]);
  const base = `/api/public/album/${token}/files`;
  const urls: ViewerUrls = { content: (f) => `${base}/${f.id}/content`, download: (f) => `${base}/${f.id}/content?download=1`, thumb: (f) => (f.has_thumb ? `${base}/${f.id}/thumb` : null) };
  return (
    <PublicShell>
      {err ? <ErrorView msg={t('public.albumPrivate')} /> : !d ? <div className="py-24 flex justify-center"><Spinner /></div> : (
        <div className="space-y-6 anim-in">
          <div>
            <p className="text-sm text-muted flex items-center gap-1.5"><Images className="size-4" />{t('public.album')} · <Link to={`/u/${d.album.owner.username}`} className="text-brand">{d.album.owner.display_name}</Link></p>
            <h1 className="text-3xl font-extrabold mt-1" dir="auto">{d.album.title}</h1>
            {d.album.description && <p className="text-muted mt-2" dir="auto">{d.album.description}</p>}
            <p className="text-xs text-faint mt-2">{t('albums.count', { n: d.files.length })}</p>
          </div>
          {d.files.length === 0 ? <EmptyState icon={<Images className="size-7" />} title={t('albums.noItems')} /> : <Gallery files={d.files.map(fill)} urls={urls} />}
        </div>
      )}
    </PublicShell>
  );
}
