import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom';
import {
  LayoutDashboard, FolderOpen, Image, Film, Music, FileImage, FileText, Star, Share2, DownloadCloud, Trash2, Settings, Menu as MenuIcon, X,
  Sun, Moon, Languages, LogOut, UserCircle2, UploadCloud, HardDrive, Lightbulb, Palette, Clapperboard, FileType2, Presentation, Sparkles, LockKeyhole,
} from 'lucide-react';
import { useAuth } from '../context/Auth';
import { useLibrary } from '../context/Library';
import { useJobs } from '../context/Jobs';
import { useDownloads } from '../context/Downloads';
import { useUploads } from '../context/Uploads';
import { useActions } from '../context/Actions';
import { usePrefs } from '../lib/i18n';
import { formatBytes } from '../lib/format';
import { IconButton, Menu, Progress, cx } from './ui';
import { UploadPanel } from './UploadPanel';
import { AudioPlayerBar } from './AudioPlayerBar';
import { Avatar } from './Avatar';
import { Logo } from './Logo';

const NAV = [
  { to: '/dashboard', key: 'nav.dashboard', icon: LayoutDashboard },
  { to: '/files', key: 'nav.files', icon: FolderOpen },
  { to: '/photos', key: 'nav.photos', icon: Image },
  { to: '/videos', key: 'nav.videos', icon: Film },
  { to: '/audio', key: 'nav.audio', icon: Music },
  { to: '/gifs', key: 'nav.gifs', icon: FileImage },
  { to: '/documents', key: 'nav.documents', icon: FileText },
  { group: 'nav.studioGroup' },
  { to: '/studio', key: 'nav.studio', icon: Sparkles, end: true },
  { to: '/ideas', key: 'nav.ideas', icon: Lightbulb },
  { to: '/studio/image', key: 'nav.imageStudio', icon: Palette },
  { to: '/studio/video', key: 'nav.videoStudio', icon: Clapperboard },
  { to: '/studio/docs', key: 'nav.docs', icon: FileType2 },
  { to: '/studio/slides', key: 'nav.slides', icon: Presentation },
  { sep: true },
  { to: '/favorites', key: 'nav.favorites', icon: Star },
  { to: '/shared', key: 'nav.shared', icon: Share2 },
  { to: '/downloads', key: 'nav.downloads', icon: DownloadCloud, badge: true },
  { to: '/trash', key: 'nav.trash', icon: Trash2 },
] as const;

export function Layout() {
  const { user, logout } = useAuth();
  const { storage, files } = useLibrary();
  const { jobs } = useJobs();
  const dls = useDownloads();
  const uploads = useUploads();
  const actions = useActions();
  const { t, lang, setLang, theme, setTheme } = usePrefs();
  const { updateProfile } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setOpen(false); }, [loc.pathname]);

  const active = jobs.filter((j) => j.status === 'queued' || j.status === 'processing').length + dls.items.filter((d) => d.status === 'downloading').length;
  const pct = storage ? (storage.used / Math.max(1, storage.quota)) * 100 : 0;
  const switchLang = () => { const l = lang === 'ar' ? 'en' : 'ar'; setLang(l); updateProfile({ language: l }).catch(() => {}); };
  const switchTheme = () => { const th = theme === 'dark' ? 'light' : 'dark'; setTheme(th); updateProfile({ theme: th }).catch(() => {}); };
  const folderFromPath = new URLSearchParams(loc.search).get('folder');

  const sidebar = (
    <div className="flex flex-col h-full">
      <div className="h-16 flex items-center gap-2.5 px-5 shrink-0"><Link to="/dashboard"><Logo /></Link></div>
      <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-0.5">
        {NAV.map((n, i) => 'sep' in n ? <div key={i} className="my-3 border-t border-line" /> : 'group' in n ? (
          <div key={i} className="mt-4 mb-1.5 pt-3 border-t border-line px-3 text-[11px] font-bold uppercase tracking-wider text-faint">{t(n.group)}</div>
        ) : (
          <NavLink key={n.to} to={n.to} end={'end' in n}
            className={({ isActive }) => cx('group flex items-center gap-3 h-10 px-3 rounded-xl text-sm font-medium transition-colors', isActive ? 'bg-gradient-to-r from-brand/20 to-brand2/10 text-fg' : 'text-muted hover:text-fg hover:bg-elevated')}>
            {({ isActive }) => (<>
              <n.icon className={cx('size-[18px] transition-colors', isActive ? 'text-brand' : 'group-hover:text-fg')} />
              <span className="flex-1">{t(n.key)}</span>
              {'badge' in n && active > 0 && <span className="min-w-5 h-5 px-1.5 rounded-full grad text-white text-[11px] font-bold flex items-center justify-center">{active}</span>}
            </>)}
          </NavLink>
        ))}
      </nav>
      <div className="p-3 space-y-2 shrink-0">
        <div className="rounded-2xl bg-elevated/70 border border-line p-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold mb-2"><HardDrive className="size-4 text-brand" />{t('storage.title')}</div>
          <Progress value={pct} />
          <p className="text-xs text-muted mt-2">{t('storage.usedOf', { used: formatBytes(storage?.used ?? 0), total: formatBytes(storage?.quota ?? 0) })}</p>
          <p className="text-[11px] text-faint">{t('storage.files', { n: files.length })}</p>
        </div>
        <NavLink to="/settings" className={({ isActive }) => cx('flex items-center gap-3 h-10 px-3 rounded-xl text-sm font-medium', isActive ? 'bg-elevated text-fg' : 'text-muted hover:text-fg hover:bg-elevated')}>
          <Settings className="size-[18px]" />{t('nav.settings')}
        </NavLink>
      </div>
    </div>
  );

  return (
    <div className="min-h-full flex">
      <aside className="hidden lg:block w-64 shrink-0 border-e border-line bg-panel sticky top-0 h-screen">{sidebar}</aside>
      {open && (
        <div className="lg:hidden fixed inset-0 z-50" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-black/60" />
          <aside className="absolute inset-y-0 start-0 w-72 bg-panel border-e border-line anim-in" onClick={(e) => e.stopPropagation()}>{sidebar}</aside>
        </div>
      )}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 glass border-b border-line flex items-center gap-2 px-3 sm:px-6">
          <IconButton className="lg:hidden" label={t('nav.menu')} onClick={() => setOpen(true)}>{open ? <X className="size-5" /> : <MenuIcon className="size-5" />}</IconButton>
          <div className="lg:hidden"><Logo small /></div>
          <div className="flex-1" />
          <input ref={input} type="file" multiple hidden onChange={(e) => { if (e.target.files) uploads.upload(e.target.files, loc.pathname === '/files' ? folderFromPath : null); e.target.value = ''; }} />
          <button onClick={() => input.current?.click()} className="hidden sm:inline-flex items-center gap-2 h-9 px-3.5 rounded-xl grad text-white text-sm font-semibold shadow-lg shadow-blue-600/20 hover:brightness-110">
            <UploadCloud className="size-4" />{t('action.upload')}
          </button>
          <IconButton className="sm:hidden" label={t('action.upload')} onClick={() => input.current?.click()}><UploadCloud className="size-5" /></IconButton>
          <IconButton label={theme === 'dark' ? t('settings.light') : t('settings.dark')} onClick={switchTheme}>{theme === 'dark' ? <Sun className="size-5" /> : <Moon className="size-5" />}</IconButton>
          <IconButton label={t('settings.language')} onClick={switchLang}><span className="text-xs font-bold flex items-center gap-1"><Languages className="size-4" />{lang === 'ar' ? 'EN' : 'ع'}</span></IconButton>
          <Menu trigger={(o) => <button onClick={o} className="ms-1 rounded-full ring-2 ring-transparent hover:ring-brand/50 transition"><Avatar user={user} size={36} /></button>} items={[
            { label: user?.display_name ?? '', icon: <UserCircle2 />, onClick: () => nav(`/u/${user?.username}`) },
            { label: t('nav.settings'), icon: <Settings />, onClick: () => nav('/settings') },
            { label: t('lock.relockAll'), icon: <LockKeyhole />, onClick: () => actions.forgetPins() },
            { divider: true, label: '', onClick: () => {} },
            { label: t('auth.logout'), icon: <LogOut />, danger: true, onClick: async () => { await logout(); nav('/'); } },
          ]} />
        </header>
        <main className="flex-1 px-3 sm:px-6 py-5 sm:py-7 pb-36 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
      <UploadPanel />
      <AudioPlayerBar />
    </div>
  );
}

export function PageHeader({ title, desc, icon, actions }: { title: React.ReactNode; desc?: React.ReactNode; icon?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5 sm:mb-6 anim-in">
      <div className="flex items-center gap-3 min-w-0">
        {icon && <div className="size-11 rounded-2xl grad flex items-center justify-center text-white shadow-lg shadow-blue-600/20 shrink-0">{icon}</div>}
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight truncate">{title}</h1>
          {desc && <p className="text-sm text-muted mt-0.5">{desc}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
