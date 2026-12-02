import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Mail, Lock, User, AtSign, CheckCircle2, Eye, EyeOff, Languages, KeyRound } from 'lucide-react';
import { useAuth } from '../context/Auth';
import { usePrefs } from '../lib/i18n';
import { Button, Input } from '../components/ui';
import { Logo } from '../components/Logo';
import { get, post } from '../lib/api';

function Shell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  const { lang, setLang } = usePrefs();
  return (
    <div className="min-h-full flex items-center justify-center px-4 py-10 relative overflow-hidden">
      <div className="pointer-events-none absolute -top-60 start-1/2 -translate-x-1/2 size-[800px] rounded-full opacity-25 blur-3xl" style={{ background: 'radial-gradient(circle, #3b82f6 0%, #8b5cf6 45%, transparent 70%)' }} />
      <button onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} className="absolute top-4 end-4 h-9 px-3 rounded-xl text-sm text-muted hover:text-fg hover:bg-elevated inline-flex items-center gap-1.5"><Languages className="size-4" />{lang === 'ar' ? 'English' : 'العربية'}</button>
      <div className="relative w-full max-w-md anim-in">
        <div className="flex justify-center mb-8"><Link to="/"><Logo /></Link></div>
        <div className="rounded-3xl border border-line bg-panel/90 backdrop-blur p-6 sm:p-8 shadow-2xl">
          <h1 className="text-2xl font-extrabold">{title}</h1>
          {subtitle && <p className="text-sm text-muted mt-1.5">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {footer && <div className="text-center text-sm text-muted mt-6">{footer}</div>}
      </div>
    </div>
  );
}

const errMsg = (e: any, t: (k: string) => string) => (e?.code && t(`err.${e.code}`) !== `err.${e.code}` ? t(`err.${e.code}`) : e?.message === 'network' ? t('err.network') : e?.message || t('err.generic'));

function PasswordInput(p: React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input {...p} type={show ? 'text' : 'password'} icon={<Lock className="size-4" />} className="pe-10" />
      <button type="button" onClick={() => setShow((s) => !s)} className="absolute end-3 top-[38px] text-faint hover:text-fg" aria-label="toggle">{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
    </div>
  );
}

export function Login() {
  const { user, login } = useAuth();
  const { t } = usePrefs();
  const nav = useNavigate();
  const loc = useLocation() as any;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={loc.state?.from || '/dashboard'} replace />;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await login(email.trim(), password); nav(loc.state?.from || '/dashboard', { replace: true }); } catch (e: any) { setErr(errMsg(e, t)); } finally { setBusy(false); }
  };
  return (
    <Shell title={t('auth.welcomeBack')} subtitle={t('auth.loginSub')} footer={<>{t('auth.noAccount')} <Link to="/signup" className="text-brand font-semibold">{t('auth.signup')}</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <Input label={t('auth.emailOrUser')} icon={<Mail className="size-4" />} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required dir="ltr" />
        <PasswordInput label={t('auth.password')} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        <div className="flex justify-end"><Link to="/forgot-password" className="text-sm text-brand">{t('auth.forgot')}</Link></div>
        {err && <p className="text-sm text-red-400 bg-red-500/10 rounded-xl px-3 py-2">{err}</p>}
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>{t('auth.login')}</Button>
      </form>
    </Shell>
  );
}

export function Signup() {
  const { user, signup } = useAuth();
  const { t } = usePrefs();
  const nav = useNavigate();
  const [f, setF] = useState({ displayName: '', username: '', email: '', password: '' });
  const [avail, setAvail] = useState<null | boolean>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (f.username.length < 3) { setAvail(null); return; }
    const h = setTimeout(() => get(`/api/auth/username-available?u=${encodeURIComponent(f.username)}`).then((r) => setAvail(r.valid ? r.available : false)).catch(() => {}), 350);
    return () => clearTimeout(h);
  }, [f.username]);
  if (user) return <Navigate to="/dashboard" replace />;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: k === 'username' ? e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, '') : e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (f.password.length < 8) { setErr(t('err.weak_password')); return; }
    setBusy(true);
    try { await signup({ ...f, email: f.email.trim() }); nav('/dashboard', { replace: true }); } catch (e: any) { setErr(errMsg(e, t)); } finally { setBusy(false); }
  };
  return (
    <Shell title={t('auth.createAccount')} subtitle={t('auth.signupSub')} footer={<>{t('auth.haveAccount')} <Link to="/login" className="text-brand font-semibold">{t('auth.login')}</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <Input label={t('auth.displayName')} icon={<User className="size-4" />} value={f.displayName} onChange={set('displayName')} required maxLength={80} autoComplete="name" />
        <Input label={t('auth.username')} icon={<AtSign className="size-4" />} value={f.username} onChange={set('username')} required minLength={3} maxLength={30} dir="ltr" autoComplete="username"
          hint={t('auth.usernameHint')} error={avail === false ? t('err.username_taken') : undefined} />
        <Input label={t('auth.email')} type="email" icon={<Mail className="size-4" />} value={f.email} onChange={set('email')} required dir="ltr" autoComplete="email" />
        <PasswordInput label={t('auth.password')} value={f.password} onChange={set('password')} required minLength={8} autoComplete="new-password" hint={t('auth.passwordHint')} />
        {err && <p className="text-sm text-red-400 bg-red-500/10 rounded-xl px-3 py-2">{err}</p>}
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} disabled={avail === false}>{t('auth.signup')}</Button>
      </form>
    </Shell>
  );
}

export function ForgotPassword() {
  const { t } = usePrefs();
  const [email, setEmail] = useState('');
  const [done, setDone] = useState<null | { emailDelivery: string }>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { setDone(await post('/api/auth/forgot', { email: email.trim() })); } catch (e: any) { setErr(errMsg(e, t)); } finally { setBusy(false); }
  };
  return (
    <Shell title={t('auth.forgotTitle')} subtitle={t('auth.forgotSub')} footer={<Link to="/login" className="text-brand font-semibold">{t('auth.backToLogin')}</Link>}>
      {done ? (
        <div className="text-center space-y-3 py-2">
          <CheckCircle2 className="size-12 text-emerald-400 mx-auto" />
          <p className="font-semibold">{t('auth.forgotDone')}</p>
          <p className="text-sm text-muted leading-relaxed">{done.emailDelivery === 'smtp' ? t('auth.forgotSent') : t('auth.forgotNoSmtp')}</p>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Input label={t('auth.email')} type="email" icon={<Mail className="size-4" />} value={email} onChange={(e) => setEmail(e.target.value)} required dir="ltr" />
          {err && <p className="text-sm text-red-400">{err}</p>}
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>{t('auth.sendReset')}</Button>
        </form>
      )}
    </Shell>
  );
}

export function ResetPassword() {
  const { t } = usePrefs();
  const [params] = useSearchParams();
  const { refresh } = useAuth();
  const nav = useNavigate();
  const token = params.get('token') || '';
  const [p1, setP1] = useState(''); const [p2, setP2] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (p1.length < 8) return setErr(t('err.weak_password'));
    if (p1 !== p2) return setErr(t('auth.mismatch'));
    setBusy(true);
    try { await post('/api/auth/reset', { token, password: p1 }); await refresh(); nav('/dashboard', { replace: true }); } catch (e: any) { setErr(errMsg(e, t)); } finally { setBusy(false); }
  };
  return (
    <Shell title={t('auth.resetTitle')} subtitle={t('auth.resetSub')} footer={<Link to="/login" className="text-brand font-semibold">{t('auth.backToLogin')}</Link>}>
      {!token ? <p className="text-sm text-red-400">{t('err.invalid_token')}</p> : (
        <form onSubmit={submit} className="space-y-4">
          <PasswordInput label={t('auth.newPassword')} value={p1} onChange={(e) => setP1(e.target.value)} required autoComplete="new-password" />
          <PasswordInput label={t('auth.confirmPassword')} value={p2} onChange={(e) => setP2(e.target.value)} required autoComplete="new-password" />
          {err && <p className="text-sm text-red-400">{err}</p>}
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} icon={<KeyRound className="size-4" />}>{t('auth.setPassword')}</Button>
        </form>
      )}
    </Shell>
  );
}
