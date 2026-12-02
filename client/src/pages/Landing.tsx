import { Link, Navigate } from 'react-router-dom';
import { UploadCloud, Film, FileOutput, Share2, ShieldCheck, FolderTree, Music, Image, Languages, Sun, Moon, ArrowLeft, ArrowRight, Download, Sparkles } from 'lucide-react';
import { useAuth } from '../context/Auth';
import { usePrefs } from '../lib/i18n';
import { Logo } from '../components/Logo';
import { Button } from '../components/ui';

export function Landing() {
  const { user, loading } = useAuth();
  const { t, lang, setLang, theme, setTheme, dir } = usePrefs();
  if (!loading && user) return <Navigate to="/dashboard" replace />;
  const Arrow = dir === 'rtl' ? ArrowLeft : ArrowRight;
  const features = [
    { icon: UploadCloud, k: 'upload' }, { icon: FolderTree, k: 'organize' }, { icon: Film, k: 'quality' },
    { icon: FileOutput, k: 'export' }, { icon: Download, k: 'download' }, { icon: Share2, k: 'share' },
    { icon: Music, k: 'player' }, { icon: ShieldCheck, k: 'secure' },
  ];
  return (
    <div className="min-h-full relative overflow-hidden">
      <div className="pointer-events-none absolute -top-40 start-1/2 -translate-x-1/2 size-[900px] rounded-full opacity-30 blur-3xl" style={{ background: 'radial-gradient(circle, #3b82f6 0%, #8b5cf6 40%, transparent 70%)' }} />
      <header className="relative z-10 max-w-6xl mx-auto flex items-center gap-3 px-5 h-20">
        <Logo />
        <div className="flex-1" />
        <button onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} className="h-9 px-3 rounded-xl text-sm text-muted hover:text-fg hover:bg-elevated inline-flex items-center gap-1.5"><Languages className="size-4" />{lang === 'ar' ? 'English' : 'العربية'}</button>
        <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="theme" className="size-9 rounded-xl text-muted hover:text-fg hover:bg-elevated inline-flex items-center justify-center">{theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}</button>
        <Link to="/login" className="hidden sm:block"><Button variant="ghost">{t('auth.login')}</Button></Link>
        <Link to="/signup"><Button variant="primary">{t('landing.cta')}</Button></Link>
      </header>

      <section className="relative z-10 max-w-6xl mx-auto px-5 pt-12 sm:pt-20 pb-16 text-center">
        <span className="inline-flex items-center gap-2 rounded-full border border-line bg-panel/70 px-4 py-1.5 text-xs font-semibold text-muted anim-in"><Sparkles className="size-3.5 text-brand2" />{t('landing.badge')}</span>
        <h1 className="mt-6 text-4xl sm:text-6xl font-extrabold tracking-tight leading-[1.15] anim-in">{t('landing.title1')}<br /><span className="grad-text">{t('landing.title2')}</span></h1>
        <p className="mt-5 text-base sm:text-lg text-muted max-w-2xl mx-auto leading-relaxed anim-in">{t('landing.subtitle')}</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3 anim-in">
          <Link to="/signup"><Button variant="primary" size="lg">{t('landing.cta')}<Arrow className="size-5" /></Button></Link>
          <Link to="/login"><Button variant="outline" size="lg">{t('landing.haveAccount')}</Button></Link>
        </div>

        <div className="mt-16 mx-auto max-w-4xl rounded-3xl border border-line bg-panel/80 p-3 shadow-2xl shadow-blue-900/20 anim-in">
          <div className="rounded-2xl bg-bg border border-line p-4 sm:p-6 grid grid-cols-2 sm:grid-cols-4 gap-3 text-start">
            {[{ i: Image, c: '#3b82f6', k: 'nav.photos' }, { i: Film, c: '#8b5cf6', k: 'nav.videos' }, { i: Music, c: '#ec4899', k: 'nav.audio' }, { i: FolderTree, c: '#22c55e', k: 'nav.documents' }].map((x) => (
              <div key={x.k} className="rounded-xl border border-line bg-card p-4">
                <x.i className="size-7" style={{ color: x.c }} />
                <p className="mt-3 font-bold text-sm">{t(x.k)}</p>
                <div className="mt-2 h-1.5 rounded-full bg-line overflow-hidden"><div className="h-full rounded-full" style={{ width: '64%', background: x.c }} /></div>
              </div>
            ))}
            <div className="col-span-2 sm:col-span-4 rounded-xl border border-line bg-card p-4 flex flex-wrap items-center gap-3">
              <Film className="size-5 text-brand2" />
              <span className="text-sm font-semibold">{t('landing.demoQuality')}</span>
              <div className="flex flex-wrap gap-1.5 ms-auto" dir="ltr">{['1080p', '720p', '480p', '360p', '240p', '144p'].map((q) => <span key={q} className="text-[11px] font-bold rounded-md px-2 py-1 bg-brand/15 text-brand">{q}</span>)}</div>
            </div>
          </div>
        </div>
      </section>

      <section className="relative z-10 max-w-6xl mx-auto px-5 pb-24">
        <h2 className="text-2xl sm:text-3xl font-extrabold text-center mb-10">{t('landing.featuresTitle')}</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {features.map((f) => (
            <div key={f.k} className="rounded-2xl border border-line bg-card p-5 hover:border-brand/40 transition">
              <div className="size-11 rounded-xl grad flex items-center justify-center text-white"><f.icon className="size-5" /></div>
              <h3 className="mt-4 font-bold">{t(`landing.f.${f.k}`)}</h3>
              <p className="mt-1.5 text-sm text-muted leading-relaxed">{t(`landing.f.${f.k}Desc`)}</p>
            </div>
          ))}
        </div>
      </section>
      <footer className="relative z-10 border-t border-line py-8 text-center text-sm text-faint">© {new Date().getFullYear()} MYSPACE STUDIO</footer>
    </div>
  );
}
