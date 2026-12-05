import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, MoreVertical, Copy, Pencil, Trash2, Lock, Unlock, LockKeyhole } from 'lucide-react';
import { PageHeader } from '../components/Layout';
import { Button, EmptyState, IconButton, Menu, Modal, Spinner, cx } from '../components/ui';
import { get, post, patch, del } from '../lib/api';
import { usePrefs } from '../lib/i18n';
import { useToast } from '../context/Toast';
import { useDialogs } from '../components/Dialogs';
import { timeAgo } from '../lib/format';
import type { StudioProjectMeta } from '../lib/types';

export interface TemplateOpt { id: string; label: string; preview: ReactNode; content: () => unknown }

export function ProjectList({ kind, title, desc, icon, templates, basePath }: { kind: 'doc' | 'slides'; title: string; desc: string; icon: ReactNode; templates: TemplateOpt[]; basePath: string }) {
  const { t, lang } = usePrefs();
  const toast = useToast();
  const dialogs = useDialogs();
  const nav = useNavigate();
  const [list, setList] = useState<StudioProjectMeta[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => get(`/api/studio/projects?kind=${kind}`).then((r) => setList(r.projects)).catch((e) => toast(e.message, 'error')), [kind, toast]);
  useEffect(() => { load(); }, [load]);
  const fail = (e: any) => toast(e.message, 'error');

  const create = async (tp: TemplateOpt) => {
    setBusy(tp.id);
    try {
      const r = await post('/api/studio/projects', { kind, title: kind === 'doc' ? t('docs.untitled') : t('slides.untitled'), content_json: tp.content() });
      nav(`${basePath}/${r.project.id}`);
    } catch (e) { fail(e); } finally { setBusy(null); }
  };
  const rename = async (p: StudioProjectMeta) => {
    const name = await dialogs.prompt({ title: t('action.rename'), value: p.title, label: t('common.name') });
    if (!name) return; try { await patch(`/api/studio/projects/${p.id}`, { title: name }); load(); } catch (e) { fail(e); }
  };
  const remove = async (p: StudioProjectMeta) => {
    if (!(await dialogs.confirm({ title: t('studio.deleteTitle'), message: t('studio.deleteMsg', { name: p.title }), danger: true, confirm: t('common.delete') }))) return;
    try { await del(`/api/studio/projects/${p.id}`); toast(t('studio.deleted')); load(); } catch (e) { fail(e); }
  };

  return (
    <div>
      <PageHeader title={title} desc={desc} icon={icon} actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setPicking(true)}>{t('studio.new')}</Button>} />
      {!list ? <div className="py-16 flex justify-center"><Spinner /></div> : list.length === 0 ? (
        <EmptyState icon={icon} title={t('studio.emptyTitle')} desc={t('studio.emptyDesc')} action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setPicking(true)}>{t('studio.new')}</Button>} />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {list.map((p) => (
            <div key={p.id} className="group rounded-2xl border border-line bg-card overflow-hidden hover:border-brand/40 transition anim-in" data-testid="project-card">
              <button onClick={() => nav(`${basePath}/${p.id}`)} className={cx('w-full aspect-[4/3] flex items-center justify-center text-white relative', kind === 'doc' ? 'bg-gradient-to-br from-sky-500/30 to-indigo-500/20' : 'bg-gradient-to-br from-violet-600/40 to-blue-600/30')}>
                <span className="opacity-80 scale-[2]">{icon}</span>
                {p.is_locked && <span className="absolute top-2 end-2 size-7 rounded-lg bg-black/55 flex items-center justify-center"><LockKeyhole className="size-3.5 text-violet-200" /></span>}
                {p.slide_count != null && <span className="absolute bottom-2 start-2 text-[11px] font-semibold rounded bg-black/55 px-1.5 py-0.5">{t('slides.count', { n: p.slide_count })}</span>}
              </button>
              <div className="p-3 flex items-start gap-1">
                <div className="flex-1 min-w-0"><p className="font-semibold text-sm truncate" dir="auto" title={p.title}>{p.title}</p><p className="text-xs text-faint">{timeAgo(p.updated_at, lang)}</p></div>
                <Menu trigger={(open) => <IconButton label={t('common.more')} onClick={open} className="-me-1.5"><MoreVertical className="size-4" /></IconButton>} items={[
                  { label: t('action.rename'), icon: <Pencil />, onClick: () => rename(p), hidden: p.is_locked },
                  { label: t('studio.duplicate'), icon: <Copy />, onClick: async () => { try { await post(`/api/studio/projects/${p.id}/duplicate`); load(); } catch (e) { fail(e); } } },
                  { label: p.is_locked ? t('lock.unlock') : t('lock.lock'), icon: p.is_locked ? <Unlock /> : <Lock />, onClick: async () => { try { await patch(`/api/studio/projects/${p.id}`, { is_locked: !p.is_locked }); load(); } catch (e) { fail(e); } } },
                  { divider: true, label: '', onClick: () => {} },
                  { label: t('common.delete'), icon: <Trash2 />, danger: true, onClick: () => remove(p), hidden: p.is_locked },
                ]} />
              </div>
            </div>
          ))}
        </div>
      )}
      <Modal open={picking} onClose={() => setPicking(false)} size="xl" title={t('studio.chooseTemplate')}>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4" data-testid="templates">
          {templates.map((tp) => (
            <button key={tp.id} disabled={!!busy} onClick={() => create(tp)} className="text-start rounded-2xl border border-line bg-card overflow-hidden hover:border-brand transition disabled:opacity-60">
              <div className="aspect-video">{tp.preview}</div>
              <div className="p-2.5 flex items-center gap-2 text-sm font-semibold">{busy === tp.id && <Spinner className="size-4" />}{tp.label}</div>
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}
