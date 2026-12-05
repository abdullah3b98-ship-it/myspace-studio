import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { UploadCloud, FolderPlus, HardDrive, Files, Star, Folder as FolderIcon, Activity as ActivityIcon, Clock, Globe, Trash2, ArrowUpRight } from 'lucide-react';
import { useAuth } from '../context/Auth';
import { useLibrary } from '../context/Library';
import { useUploads } from '../context/Uploads';
import { useActions } from '../context/Actions';
import { usePrefs } from '../lib/i18n';
import { get } from '../lib/api';
import { CATEGORY_META, formatBytes, timeAgo } from '../lib/format';
import { Card, Progress, Spinner, Button } from '../components/ui';
import { FileThumb } from '../components/FileThumb';
import type { Activity, Category, FileItem, Folder } from '../lib/types';

export function Dashboard() {
  const { user } = useAuth();
  const lib = useLibrary();
  const uploads = useUploads();
  const a = useActions();
  const { t, lang } = usePrefs();
  const nav = useNavigate();
  const [d, setD] = useState<any>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { get('/api/dashboard').then(setD).catch(() => {}); }, [lib.files.length, lib.folders.length, lib.storage?.used]);

  if (!d) return <div className="py-24 flex justify-center"><Spinner /></div>;
  const storage = d.storage;
  const pct = (storage.used / Math.max(1, storage.quota)) * 100;
  const chart = (d.byCategory as { category: Category; bytes: number; count: number }[]).filter((c) => c.bytes > 0).sort((x, y) => y.bytes - x.bytes)
    .map((c) => ({ name: t(`cat.${c.category}`), value: Number(c.bytes), count: c.count, color: CATEGORY_META[c.category].color }));
  const extra = Number(storage.derived) + Number(storage.previews);
  if (extra > 0) chart.push({ name: t('dash.derived'), value: extra, count: 0, color: '#475569' });
  const hour = new Date().getHours();
  const greet = hour < 12 ? t('dash.morning') : hour < 18 ? t('dash.afternoon') : t('dash.evening');
  const recent: FileItem[] = d.recentFiles.map((f: FileItem) => lib.fileById.get(f.id) ?? f);
  const favs: FileItem[] = d.favorites.map((f: FileItem) => lib.fileById.get(f.id) ?? f);

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-3xl border border-line p-6 sm:p-8 anim-in" style={{ background: 'linear-gradient(135deg, rgb(59 130 246 / .18), rgb(139 92 246 / .18))' }}>
        <div className="absolute -end-20 -top-20 size-72 rounded-full blur-3xl opacity-40 grad" />
        <div className="relative flex flex-wrap items-center gap-4 justify-between">
          <div>
            <p className="text-sm text-muted">{greet}</p>
            <h1 className="text-2xl sm:text-3xl font-extrabold mt-1">{t('dash.welcome', { name: user?.display_name ?? '' })}</h1>
            <p className="text-sm text-muted mt-2">{t('dash.summary', { files: d.totals.files, folders: d.totals.folders, size: formatBytes(storage.used) })}</p>
          </div>
          <div className="flex gap-2">
            <input ref={input} type="file" multiple hidden onChange={(e) => { if (e.target.files) uploads.upload(e.target.files, null); e.target.value = ''; }} />
            <Button variant="primary" size="lg" icon={<UploadCloud className="size-5" />} onClick={() => input.current?.click()}>{t('action.upload')}</Button>
            <Button variant="outline" size="lg" icon={<FolderPlus className="size-5" />} onClick={async () => { await a.newFolder(null); }}>{t('folder.new')}</Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[
          { icon: HardDrive, label: t('dash.used'), value: formatBytes(storage.used), sub: `${pct.toFixed(1)}%`, color: '#3b82f6' },
          { icon: HardDrive, label: t('dash.remaining'), value: formatBytes(storage.remaining), sub: t('dash.ofTotal', { total: formatBytes(storage.quota) }), color: '#22c55e' },
          { icon: Files, label: t('dash.files'), value: String(d.totals.files), sub: t('dash.publicCount', { n: d.totals.public }), color: '#8b5cf6' },
          { icon: Star, label: t('nav.favorites'), value: String(d.totals.favorites), sub: t('dash.trashCount', { n: d.totals.trashed }), color: '#f59e0b' },
        ].map((s, i) => (
          <Card key={i} className="p-4 sm:p-5 anim-in">
            <div className="flex items-center gap-2 text-xs text-muted"><s.icon className="size-4" style={{ color: s.color }} />{s.label}</div>
            <p className="text-xl sm:text-2xl font-extrabold mt-2 tabular-nums">{s.value}</p>
            <p className="text-xs text-faint mt-1">{s.sub}</p>
          </Card>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="p-5 lg:col-span-1">
          <h2 className="font-bold mb-1">{t('dash.storage')}</h2>
          <p className="text-xs text-faint mb-3">{t('storage.usedOf', { used: formatBytes(storage.used), total: formatBytes(storage.quota) })}</p>
          <Progress value={pct} className="h-2" />
          {chart.length === 0 ? <p className="text-sm text-faint text-center py-12">{t('dash.noData')}</p> : (
            <>
              <div className="h-52 mt-3" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={chart} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2} stroke="none">
                      {chart.map((c, i) => <Cell key={i} fill={c.color} />)}
                    </Pie>
                    <Tooltip formatter={(v: any) => formatBytes(Number(v))} contentStyle={{ background: 'var(--elevated)', border: '1px solid var(--line)', borderRadius: 12, color: 'var(--fg)' }} itemStyle={{ color: 'var(--fg)' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2 mt-2">
                {chart.map((c) => (
                  <div key={c.name} className="flex items-center gap-2 text-sm">
                    <span className="size-2.5 rounded-full" style={{ background: c.color }} />
                    <span className="flex-1">{c.name}{c.count ? <span className="text-faint text-xs"> · {c.count}</span> : null}</span>
                    <span className="text-muted tabular-nums text-xs">{formatBytes(c.value)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>

        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold flex items-center gap-2"><Clock className="size-4 text-brand" />{t('dash.recentFiles')}</h2>
            <Link to="/files" className="text-xs text-brand inline-flex items-center gap-1">{t('common.viewAll')}<ArrowUpRight className="size-3.5 rtl:-scale-x-100" /></Link>
          </div>
          {recent.length === 0 ? <p className="text-sm text-faint text-center py-12">{t('dash.noFiles')}</p> : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {recent.map((f, i) => (
                <button key={f.id} onClick={() => a.openViewer(recent, i)} className="text-start rounded-xl border border-line overflow-hidden hover:border-brand/50 transition group">
                  <div className="aspect-[4/3] bg-elevated"><FileThumb file={f} preview /></div>
                  <div className="p-2.5"><p className="text-xs font-semibold truncate" dir="auto">{f.name}</p><p className="text-[11px] text-faint">{formatBytes(f.size_bytes)}</p></div>
                </button>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="p-5">
          <h2 className="font-bold flex items-center gap-2 mb-3"><FolderIcon className="size-4 text-brand" />{t('dash.recentFolders')}</h2>
          {d.recentFolders.length === 0 ? <p className="text-sm text-faint py-6 text-center">{t('dash.noFolders')}</p> : (
            <div className="space-y-1">
              {d.recentFolders.map((f: Folder) => (
                <button key={f.id} onClick={() => nav(`/files?folder=${f.id}`)} className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-elevated text-start">
                  <FolderIcon className="size-5" style={{ color: f.color }} fill={`${f.color}30`} />
                  <span className="flex-1 text-sm truncate" dir="auto">{f.name}</span>
                  <span className="text-xs text-faint">{timeAgo(f.updated_at, lang)}</span>
                </button>
              ))}
            </div>
          )}
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold flex items-center gap-2"><Star className="size-4 text-amber-400" />{t('nav.favorites')}</h2>
            <Link to="/favorites" className="text-xs text-brand">{t('common.viewAll')}</Link>
          </div>
          {favs.length === 0 ? <p className="text-sm text-faint py-6 text-center">{t('dash.noFavs')}</p> : (
            <div className="space-y-1">
              {favs.slice(0, 6).map((f, i) => (
                <button key={f.id} onClick={() => a.openViewer(favs, i)} className="w-full flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-elevated text-start">
                  <span className="size-9 rounded-lg overflow-hidden bg-elevated shrink-0"><FileThumb file={f} /></span>
                  <span className="flex-1 min-w-0"><span className="block text-sm truncate" dir="auto">{f.name}</span><span className="block text-[11px] text-faint">{formatBytes(f.size_bytes)}</span></span>
                </button>
              ))}
            </div>
          )}
        </Card>
        <Card className="p-5">
          <h2 className="font-bold flex items-center gap-2 mb-3"><ActivityIcon className="size-4 text-brand2" />{t('dash.activity')}</h2>
          {d.activity.length === 0 ? <p className="text-sm text-faint py-6 text-center">{t('dash.noActivity')}</p> : (
            <ol className="space-y-3">
              {d.activity.map((x: Activity) => (
                <li key={x.id} className="flex gap-3 text-sm">
                  <span className="mt-1.5 size-2 rounded-full grad shrink-0" />
                  <span className="flex-1 min-w-0">
                    <span className="block"><span className="font-medium">{t(`act.${x.action}`) !== `act.${x.action}` ? t(`act.${x.action}`) : x.action}</span>{x.target_name ? <span className="text-muted" dir="auto"> · {x.target_name}</span> : x.details?.count ? <span className="text-muted"> · {x.details.count}</span> : null}</span>
                    <span className="block text-[11px] text-faint">{timeAgo(x.created_at, lang)}</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
      <div className="flex flex-wrap gap-3 text-xs text-faint">
        <span className="inline-flex items-center gap-1"><Globe className="size-3.5" />{location.origin}/u/{user?.username}</span>
        <span className="inline-flex items-center gap-1"><Trash2 className="size-3.5" />{t('dash.trashSize', { size: formatBytes(Number(storage.trash)) })}</span>
      </div>
    </div>
  );
}
