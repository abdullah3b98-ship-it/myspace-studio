import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Settings as SettingsIcon, Camera, Save, KeyRound, Trash2, Sun, Moon, Globe, Lock, Activity as ActivityIcon, HardDrive, UserCircle2 } from 'lucide-react';
import { useAuth } from '../context/Auth';
import { useLibrary } from '../context/Library';
import { useToast } from '../context/Toast';
import { usePrefs } from '../lib/i18n';
import { api, post, del, get } from '../lib/api';
import { formatBytes, timeAgo } from '../lib/format';
import { PageHeader } from '../components/Layout';
import { Avatar } from '../components/Avatar';
import { Button, Card, Input, Textarea, Toggle, Segmented, Modal, Progress } from '../components/ui';
import type { Activity } from '../lib/types';

export function SettingsPage() {
  const { user, setUser, updateProfile, logout } = useAuth();
  const { storage } = useLibrary();
  const toast = useToast();
  const { t, lang, setLang, theme, setTheme } = usePrefs();
  const nav = useNavigate();
  const [p, setP] = useState({ displayName: user!.display_name, username: user!.username, bio: user!.bio });
  const [saving, setSaving] = useState(false);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [pwBusy, setPwBusy] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [delPw, setDelPw] = useState('');
  const [delBusy, setDelBusy] = useState(false);
  const [activity, setActivity] = useState<Activity[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fail = (e: any) => toast(e.message, 'error');

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault(); setSaving(true);
    try { await updateProfile(p); toast(t('settings.saved')); } catch (er) { fail(er); } finally { setSaving(false); }
  };
  const pref = async (body: any) => { try { await updateProfile(body); toast(t('settings.saved')); } catch (er) { fail(er); } };
  const avatar = async (f: File) => {
    const fd = new FormData(); fd.append('avatar', f);
    try { const r = await api('POST', '/api/me/avatar', fd); setUser(r.user); toast(t('settings.avatarUpdated')); } catch (er) { fail(er); }
  };
  const changePw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.next.length < 8) return toast(t('err.weak_password'), 'error');
    setPwBusy(true);
    try { await post('/api/me/password', { currentPassword: pw.current, newPassword: pw.next }); setPw({ current: '', next: '' }); toast(t('settings.pwChanged')); } catch (er) { fail(er); } finally { setPwBusy(false); }
  };
  const deleteAccount = async () => {
    setDelBusy(true);
    try { await del('/api/me', { password: delPw }); await logout(); nav('/', { replace: true }); toast(t('settings.deleted')); } catch (er) { fail(er); } finally { setDelBusy(false); }
  };

  return (
    <>
      <PageHeader icon={<SettingsIcon className="size-5" />} title={t('nav.settings')} desc={t('page.settingsDesc')} />
      <div className="grid lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          <Card className="p-5 sm:p-6">
            <h2 className="font-bold flex items-center gap-2 mb-5"><UserCircle2 className="size-5 text-brand" />{t('settings.profile')}</h2>
            <div className="flex items-center gap-4 mb-6">
              <div className="relative">
                <Avatar user={user} size={80} />
                <button onClick={() => fileRef.current?.click()} className="absolute -bottom-1 -end-1 size-8 rounded-full grad text-white flex items-center justify-center shadow-lg" aria-label={t('settings.changeAvatar')}><Camera className="size-4" /></button>
                <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) avatar(f); e.target.value = ''; }} />
              </div>
              <div>
                <p className="font-bold">{user!.display_name}</p><p className="text-sm text-muted" dir="ltr">@{user!.username} · {user!.email}</p>
                {user!.avatar_url && <button className="text-xs text-red-400 mt-1" onClick={async () => { try { const r = await del('/api/me/avatar'); setUser(r.user); } catch (er) { fail(er); } }}>{t('settings.removeAvatar')}</button>}
              </div>
            </div>
            <form onSubmit={saveProfile} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <Input label={t('auth.displayName')} value={p.displayName} onChange={(e) => setP({ ...p, displayName: e.target.value })} maxLength={80} required />
                <Input label={t('auth.username')} value={p.username} dir="ltr" onChange={(e) => setP({ ...p, username: e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, '') })} minLength={3} maxLength={30} required hint={`${location.origin}/u/${p.username}`} />
              </div>
              <Textarea label={t('settings.bio')} value={p.bio} onChange={(e) => setP({ ...p, bio: e.target.value })} maxLength={500} placeholder={t('settings.bioPh')} />
              <Button type="submit" variant="primary" icon={<Save className="size-4" />} loading={saving}>{t('common.save')}</Button>
            </form>
          </Card>

          <Card className="p-5 sm:p-6 space-y-5">
            <h2 className="font-bold flex items-center gap-2"><Globe className="size-5 text-brand" />{t('settings.prefs')}</h2>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm font-medium">{t('settings.theme')}</span>
              <Segmented value={theme} onChange={(v) => { setTheme(v); pref({ theme: v }); }} options={[{ value: 'dark', label: <><Moon className="size-4" />{t('settings.dark')}</> }, { value: 'light', label: <><Sun className="size-4" />{t('settings.light')}</> }]} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm font-medium">{t('settings.language')}</span>
              <Segmented value={lang} onChange={(v) => { setLang(v); pref({ language: v }); }} options={[{ value: 'ar', label: 'العربية' }, { value: 'en', label: 'English' }]} />
            </div>
          </Card>

          <Card className="p-5 sm:p-6 space-y-5">
            <h2 className="font-bold flex items-center gap-2"><Lock className="size-5 text-brand" />{t('settings.privacy')}</h2>
            <Toggle checked={user!.is_public_profile} onChange={(v) => pref({ isPublicProfile: v })} label={t('settings.publicProfile')} desc={t('settings.publicProfileDesc')} />
            <Toggle checked={user!.default_file_visibility === 'public'} onChange={(v) => pref({ defaultFileVisibility: v ? 'public' : 'private' })} label={t('settings.defaultPublic')} desc={t('settings.defaultPublicDesc')} />
          </Card>

          <Card className="p-5 sm:p-6">
            <h2 className="font-bold flex items-center gap-2 mb-4"><KeyRound className="size-5 text-brand" />{t('settings.password')}</h2>
            <form onSubmit={changePw} className="grid sm:grid-cols-2 gap-4 items-end">
              <Input label={t('settings.currentPw')} type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" required />
              <Input label={t('auth.newPassword')} type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" required minLength={8} />
              <Button type="submit" variant="secondary" loading={pwBusy} className="sm:col-span-2 justify-self-start">{t('settings.changePw')}</Button>
            </form>
            <p className="text-xs text-faint mt-3">{t('settings.pwNote')}</p>
          </Card>

          <Card className="p-5 sm:p-6 border-red-500/30">
            <h2 className="font-bold flex items-center gap-2 text-red-400"><Trash2 className="size-5" />{t('settings.danger')}</h2>
            <p className="text-sm text-muted mt-2 mb-4">{t('settings.deleteDesc')}</p>
            <Button variant="danger" onClick={() => setDelOpen(true)}>{t('settings.deleteAccount')}</Button>
          </Card>
        </div>

        <div className="space-y-5">
          <Card className="p-5">
            <h2 className="font-bold flex items-center gap-2 mb-3"><HardDrive className="size-5 text-brand" />{t('storage.title')}</h2>
            <Progress value={((storage?.used ?? 0) / Math.max(1, storage?.quota ?? 1)) * 100} className="h-2" />
            <p className="text-sm text-muted mt-2">{t('storage.usedOf', { used: formatBytes(storage?.used ?? 0), total: formatBytes(storage?.quota ?? 0) })}</p>
            <p className="text-xs text-faint mt-1">{t('settings.quotaNote')}</p>
          </Card>
          <Card className="p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-bold flex items-center gap-2"><ActivityIcon className="size-5 text-brand2" />{t('settings.activity')}</h2>
              {!activity && <Button size="sm" variant="ghost" onClick={() => get('/api/activity?limit=100').then((r) => setActivity(r.activity)).catch(fail)}>{t('common.show')}</Button>}
            </div>
            {activity && (
              <ol className="space-y-2.5 max-h-[480px] overflow-y-auto">
                {activity.map((x) => (
                  <li key={x.id} className="text-sm flex gap-2">
                    <span className="mt-1.5 size-1.5 rounded-full bg-brand shrink-0" />
                    <span className="min-w-0"><span className="font-medium">{t(`act.${x.action}`) !== `act.${x.action}` ? t(`act.${x.action}`) : x.action}</span>{x.target_name && <span className="text-muted" dir="auto"> · {x.target_name}</span>}<span className="block text-[11px] text-faint">{timeAgo(x.created_at, lang)}</span></span>
                  </li>
                ))}
                {activity.length === 0 && <p className="text-sm text-faint">{t('dash.noActivity')}</p>}
              </ol>
            )}
          </Card>
        </div>
      </div>

      <Modal open={delOpen} onClose={() => setDelOpen(false)} size="sm" title={t('settings.deleteAccount')}
        footer={<><Button variant="ghost" onClick={() => setDelOpen(false)}>{t('common.cancel')}</Button><Button variant="danger" loading={delBusy} disabled={!delPw} onClick={deleteAccount}>{t('settings.deleteForever')}</Button></>}>
        <p className="text-sm text-muted mb-4">{t('settings.deleteConfirm')}</p>
        <Input label={t('auth.password')} type="password" value={delPw} onChange={(e) => setDelPw(e.target.value)} autoComplete="current-password" />
      </Modal>
    </>
  );
}
