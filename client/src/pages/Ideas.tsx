import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lightbulb, Plus, Search, Pin, PinOff, Archive, ArchiveRestore, Trash2, MoreVertical, FileType2, Presentation, Paperclip, X, CheckSquare, Square, Pencil, Tag as TagIcon } from 'lucide-react';
import { PageHeader } from '../components/Layout';
import { Button, IconButton, Input, Menu, Modal, Select, Spinner, Textarea, EmptyState, Toggle, cx } from '../components/ui';
import { FileThumb } from '../components/FileThumb';
import { MediaPicker, uid } from '../studio/shared';
import { get, post, patch, del } from '../lib/api';
import { usePrefs } from '../lib/i18n';
import { useToast } from '../context/Toast';
import { useDialogs } from '../components/Dialogs';
import { useLibrary } from '../context/Library';
import { useActions } from '../context/Actions';
import { timeAgo } from '../lib/format';
import type { Idea } from '../lib/types';

export const IDEA_COLORS: Record<string, string> = {
  default: '#6366f1', red: '#ef4444', orange: '#f97316', yellow: '#eab308', green: '#22c55e', teal: '#14b8a6', blue: '#3b82f6', purple: '#a855f7', pink: '#ec4899', gray: '#6b7280',
};

type Draft = { title: string; content: string; color: string; category: string; tags: string[]; checklist: Idea['checklist']; attachedFileIds: string[]; isPinned: boolean; isArchived: boolean };
const blank = (): Draft => ({ title: '', content: '', color: 'default', category: 'general', tags: [], checklist: [], attachedFileIds: [], isPinned: false, isArchived: false });
const toDraft = (i: Idea): Draft => ({ title: i.title, content: i.content, color: i.color, category: i.category, tags: i.tags, checklist: i.checklist, attachedFileIds: i.attached_file_ids, isPinned: i.is_pinned, isArchived: i.is_archived });

export function IdeasPage() {
  const { t, lang } = usePrefs();
  const toast = useToast();
  const dialogs = useDialogs();
  const nav = useNavigate();
  const { fileById } = useLibrary();
  const a = useActions();
  const [data, setData] = useState<{ ideas: Idea[]; categories: { category: string; n: number }[]; tags: { tag: string; n: number }[] } | null>(null);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [tag, setTag] = useState('');
  const [color, setColor] = useState('');
  const [archived, setArchived] = useState(false);
  const [edit, setEdit] = useState<{ id?: string; draft: Draft } | null>(null);

  const load = useCallback(async () => {
    const p = new URLSearchParams();
    if (q.trim()) p.set('q', q.trim()); if (category) p.set('category', category); if (tag) p.set('tag', tag); if (color) p.set('color', color); if (archived) p.set('archived', '1');
    try { setData(await get(`/api/ideas?${p}`)); } catch (e: any) { toast(e.message, 'error'); }
  }, [q, category, tag, color, archived, toast]);
  useEffect(() => { const tm = setTimeout(load, q ? 250 : 0); return () => clearTimeout(tm); }, [load, q]);

  const save = async (id: string | undefined, d: Draft) => {
    try {
      if (id) await patch(`/api/ideas/${id}`, d); else await post('/api/ideas', d);
      toast(t('ideas.saved'), 'success'); setEdit(null); load();
    } catch (e: any) { toast(e.message, 'error'); }
  };
  const quick = async (i: Idea, p: Partial<Draft>) => { try { await patch(`/api/ideas/${i.id}`, p); load(); } catch (e: any) { toast(e.message, 'error'); } };
  const remove = async (i: Idea) => {
    if (!(await dialogs.confirm({ title: t('ideas.deleteTitle'), message: t('ideas.deleteMsg'), danger: true, confirm: t('common.delete') }))) return;
    try { await del(`/api/ideas/${i.id}`); toast(t('ideas.deleted')); load(); } catch (e: any) { toast(e.message, 'error'); }
  };
  const convert = async (i: Idea, kind: 'doc' | 'slides') => {
    try { const r = await post(`/api/ideas/${i.id}/convert`, { kind, lang }); toast(t('ideas.converted'), 'success'); nav(`/studio/${kind === 'doc' ? 'docs' : 'slides'}/${r.project.id}`); }
    catch (e: any) { toast(e.message, 'error'); }
  };

  const ideas = data?.ideas ?? [];
  const pinned = ideas.filter((i) => i.is_pinned);
  const rest = ideas.filter((i) => !i.is_pinned);
  const filtersOn = !!(q || category || tag || color);

  const card = (i: Idea) => {
    const c = IDEA_COLORS[i.color] ?? IDEA_COLORS.default;
    const done = i.checklist.filter((x) => x.done).length;
    return (
      <div key={i.id} className="break-inside-avoid mb-4 rounded-2xl border bg-card overflow-hidden group anim-in" style={{ borderColor: `${c}55` }} data-testid="idea-card">
        <div className="h-1.5" style={{ background: c }} />
        <div className="p-4 cursor-pointer" onClick={() => setEdit({ id: i.id, draft: toDraft(i) })}>
          <div className="flex items-start gap-2">
            <h3 className="flex-1 font-bold text-[15px] leading-snug break-words" dir="auto">{i.title || t('ideas.untitled')}</h3>
            {i.is_pinned && <Pin className="size-4 shrink-0" style={{ color: c }} />}
          </div>
          {i.content && <p className="text-sm text-muted mt-2 whitespace-pre-wrap line-clamp-6 break-words" dir="auto">{i.content}</p>}
          {i.checklist.length > 0 && (
            <div className="mt-3 space-y-1">
              {i.checklist.slice(0, 5).map((x) => (
                <button key={x.id} onClick={(e) => { e.stopPropagation(); quick(i, { checklist: i.checklist.map((y) => (y.id === x.id ? { ...y, done: !y.done } : y)) }); }} className="flex items-center gap-2 text-sm w-full text-start">
                  {x.done ? <CheckSquare className="size-4 shrink-0" style={{ color: c }} /> : <Square className="size-4 shrink-0 text-faint" />}
                  <span className={cx('truncate', x.done && 'line-through text-faint')} dir="auto">{x.text}</span>
                </button>
              ))}
              <p className="text-[11px] text-faint">{t('ideas.progress', { done, n: i.checklist.length })}</p>
            </div>
          )}
          {i.attached_file_ids.length > 0 && (
            <div className="mt-3 flex gap-1.5 flex-wrap">
              {i.attached_file_ids.slice(0, 4).map((id) => fileById.get(id)).filter(Boolean).map((f) => (
                <button key={f!.id} onClick={(e) => { e.stopPropagation(); a.openViewer([f!], 0); }} className="size-12 rounded-lg overflow-hidden bg-elevated border border-line"><FileThumb file={f!} /></button>
              ))}
              {i.attached_file_ids.length > 4 && <span className="size-12 rounded-lg bg-elevated flex items-center justify-center text-xs text-muted">+{i.attached_file_ids.length - 4}</span>}
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {i.category && i.category !== 'general' && <span className="text-[11px] font-semibold rounded-full px-2 py-0.5 bg-elevated text-muted">{i.category}</span>}
            {i.tags.map((tg) => <button key={tg} onClick={(e) => { e.stopPropagation(); setTag(tg); }} className="text-[11px] font-semibold rounded-full px-2 py-0.5" style={{ background: `${c}22`, color: c }}>#{tg}</button>)}
          </div>
        </div>
        <div className="flex items-center gap-1 px-2 pb-2">
          <span className="text-[11px] text-faint ps-2 flex-1">{timeAgo(i.updated_at, lang)}</span>
          <IconButton label={i.is_pinned ? t('ideas.unpin') : t('ideas.pin')} onClick={() => quick(i, { isPinned: !i.is_pinned })}>{i.is_pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}</IconButton>
          <Menu trigger={(open) => <IconButton label={t('common.more')} onClick={open}><MoreVertical className="size-4" /></IconButton>} items={[
            { label: t('common.edit'), icon: <Pencil />, onClick: () => setEdit({ id: i.id, draft: toDraft(i) }) },
            { label: t('ideas.toDoc'), icon: <FileType2 />, onClick: () => convert(i, 'doc') },
            { label: t('ideas.toSlides'), icon: <Presentation />, onClick: () => convert(i, 'slides') },
            { label: i.is_archived ? t('ideas.unarchive') : t('ideas.archive'), icon: i.is_archived ? <ArchiveRestore /> : <Archive />, onClick: () => quick(i, { isArchived: !i.is_archived }) },
            { divider: true, label: '', onClick: () => {} },
            { label: t('common.delete'), icon: <Trash2 />, danger: true, onClick: () => remove(i) },
          ]} />
        </div>
      </div>
    );
  };

  return (
    <div>
      <PageHeader title={t('nav.ideas')} desc={t('ideas.desc')} icon={<Lightbulb className="size-5" />}
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEdit({ draft: blank() })}>{t('ideas.new')}</Button>} />
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="relative flex-1 min-w-[180px] max-w-md">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 size-4 text-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('ideas.search')} className="w-full h-10 rounded-xl bg-panel border border-line ps-9 pe-3 text-sm outline-none focus:border-brand" />
        </div>
        <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t('ideas.category')}>
          <option value="">{t('ideas.allCategories')}</option>{data?.categories.map((c) => <option key={c.category} value={c.category}>{c.category === 'general' ? t('ideas.general') : c.category} ({c.n})</option>)}
        </Select>
        <Button variant={archived ? 'outline' : 'ghost'} icon={<Archive className="size-4" />} onClick={() => setArchived((v) => !v)}>{archived ? t('ideas.showActive') : t('ideas.showArchived')}</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-5">
        {Object.entries(IDEA_COLORS).map(([k, v]) => (
          <button key={k} onClick={() => setColor(color === k ? '' : k)} title={t(`color.${k}`)} aria-label={t(`color.${k}`)} aria-pressed={color === k}
            className={cx('size-6 rounded-full border-2 transition', color === k ? 'border-fg scale-110' : 'border-transparent')} style={{ background: v }} />
        ))}
        {(data?.tags.length ?? 0) > 0 && <span className="mx-1 h-5 border-s border-line" />}
        {data?.tags.slice(0, 20).map((x) => (
          <button key={x.tag} onClick={() => setTag(tag === x.tag ? '' : x.tag)} className={cx('h-7 px-2.5 rounded-full border text-xs font-semibold', tag === x.tag ? 'border-brand bg-brand/15 text-brand' : 'border-line text-muted hover:bg-elevated')}>#{x.tag} <span className="opacity-60">{x.n}</span></button>
        ))}
        {filtersOn && <Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => { setQ(''); setCategory(''); setTag(''); setColor(''); }}>{t('browser.clearFilters')}</Button>}
      </div>
      {!data ? <div className="py-16 flex justify-center"><Spinner /></div> : ideas.length === 0 ? (
        <EmptyState icon={<Lightbulb className="size-7" />} title={filtersOn ? t('browser.noResults') : archived ? t('ideas.noArchived') : t('ideas.empty')} desc={filtersOn || archived ? undefined : t('ideas.emptyDesc')}
          action={!filtersOn && !archived ? <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEdit({ draft: blank() })}>{t('ideas.new')}</Button> : undefined} />
      ) : (
        <>
          {pinned.length > 0 && <><h2 className="text-xs font-bold uppercase tracking-wider text-faint mb-3">{t('ideas.pinned')}</h2><div className="columns-1 sm:columns-2 lg:columns-3 2xl:columns-4 gap-4 mb-4">{pinned.map(card)}</div></>}
          {rest.length > 0 && pinned.length > 0 && <h2 className="text-xs font-bold uppercase tracking-wider text-faint mb-3">{t('ideas.others')}</h2>}
          <div className="columns-1 sm:columns-2 lg:columns-3 2xl:columns-4 gap-4">{rest.map(card)}</div>
        </>
      )}
      {edit && <IdeaEditor initial={edit.draft} isNew={!edit.id} categories={data?.categories.map((c) => c.category) ?? []} onClose={() => setEdit(null)} onSave={(d) => save(edit.id, d)} />}
    </div>
  );
}

function IdeaEditor({ initial, isNew, categories, onClose, onSave }: { initial: Draft; isNew: boolean; categories: string[]; onClose: () => void; onSave: (d: Draft) => Promise<void> }) {
  const { t } = usePrefs();
  const { fileById } = useLibrary();
  const [d, setD] = useState<Draft>(initial);
  const [tagInput, setTagInput] = useState('');
  const [item, setItem] = useState('');
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const addTag = () => { const v = tagInput.trim().replace(/^#/, ''); if (v && !d.tags.includes(v)) set({ tags: [...d.tags, v].slice(0, 20) }); setTagInput(''); };
  const addItem = () => { const v = item.trim(); if (v) set({ checklist: [...d.checklist, { id: uid(), text: v, done: false }] }); setItem(''); };
  const valid = d.title.trim() || d.content.trim() || d.checklist.length;
  const c = IDEA_COLORS[d.color] ?? IDEA_COLORS.default;
  const cats = useMemo(() => [...new Set(['general', ...categories])], [categories]);
  return (
    <Modal open onClose={onClose} size="lg" title={<span className="flex items-center gap-2"><Lightbulb className="size-5" style={{ color: c }} />{isNew ? t('ideas.new') : t('ideas.edit')}</span>}
      footer={<><Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={!valid} onClick={async () => { setBusy(true); await onSave(d); setBusy(false); }}>{t('common.save')}</Button></>}>
      <div className="space-y-4">
        <Input autoFocus label={t('ideas.title')} value={d.title} onChange={(e) => set({ title: e.target.value })} maxLength={200} dir="auto" />
        <Textarea label={t('ideas.content')} value={d.content} onChange={(e) => set({ content: e.target.value })} rows={6} dir="auto" placeholder={t('ideas.contentPh')} />
        <div>
          <p className="text-sm font-medium mb-2">{t('ideas.checklist')}</p>
          <div className="space-y-1.5">
            {d.checklist.map((x) => (
              <div key={x.id} className="flex items-center gap-2">
                <button onClick={() => set({ checklist: d.checklist.map((y) => (y.id === x.id ? { ...y, done: !y.done } : y)) })}>{x.done ? <CheckSquare className="size-4 text-brand" /> : <Square className="size-4 text-faint" />}</button>
                <input value={x.text} onChange={(e) => set({ checklist: d.checklist.map((y) => (y.id === x.id ? { ...y, text: e.target.value } : y)) })} className={cx('flex-1 bg-transparent text-sm outline-none border-b border-transparent focus:border-line', x.done && 'line-through text-faint')} dir="auto" />
                <IconButton label={t('common.delete')} onClick={() => set({ checklist: d.checklist.filter((y) => y.id !== x.id) })}><X className="size-4" /></IconButton>
              </div>
            ))}
            <form onSubmit={(e) => { e.preventDefault(); addItem(); }} className="flex gap-2"><input value={item} onChange={(e) => setItem(e.target.value)} placeholder={t('ideas.addItem')} className="flex-1 h-9 rounded-lg bg-panel border border-line px-3 text-sm outline-none focus:border-brand" dir="auto" /><Button size="sm" type="submit" icon={<Plus className="size-4" />}>{t('common.add')}</Button></form>
          </div>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="block text-sm font-medium mb-1.5">{t('ideas.category')}</span>
            <input list="idea-cats" value={d.category === 'general' ? '' : d.category} placeholder={t('ideas.general')} onChange={(e) => set({ category: e.target.value || 'general' })} className="w-full h-10 rounded-xl bg-panel border border-line px-3 text-sm outline-none focus:border-brand" dir="auto" />
            <datalist id="idea-cats">{cats.filter((x) => x !== 'general').map((x) => <option key={x} value={x} />)}</datalist>
          </label>
          <div>
            <span className="block text-sm font-medium mb-1.5">{t('ideas.color')}</span>
            <div className="flex flex-wrap gap-2 pt-1.5">{Object.entries(IDEA_COLORS).map(([k, v]) => <button key={k} onClick={() => set({ color: k })} aria-label={t(`color.${k}`)} title={t(`color.${k}`)} className={cx('size-7 rounded-full border-2', d.color === k ? 'border-fg' : 'border-transparent')} style={{ background: v }} />)}</div>
          </div>
        </div>
        <div>
          <span className="block text-sm font-medium mb-1.5 flex items-center gap-1.5"><TagIcon className="size-4" />{t('action.tags')}</span>
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-panel p-2">
            {d.tags.map((tg) => <span key={tg} className="inline-flex items-center gap-1 h-7 ps-2.5 pe-1 rounded-full text-xs font-semibold" style={{ background: `${c}22`, color: c }}>#{tg}<button onClick={() => set({ tags: d.tags.filter((x) => x !== tg) })} aria-label={t('common.delete')}><X className="size-3.5" /></button></span>)}
            <input value={tagInput} onChange={(e) => setTagInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(); } }} onBlur={addTag} placeholder={t('ideas.tagPh')} className="flex-1 min-w-[120px] bg-transparent text-sm outline-none h-7" dir="auto" />
          </div>
        </div>
        <div>
          <div className="flex items-center justify-between mb-1.5"><span className="text-sm font-medium flex items-center gap-1.5"><Paperclip className="size-4" />{t('ideas.attachments')}</span><Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setPicker(true)}>{t('ideas.attach')}</Button></div>
          {d.attachedFileIds.length === 0 ? <p className="text-xs text-faint">{t('ideas.noAttachments')}</p> : (
            <div className="flex flex-wrap gap-2">
              {d.attachedFileIds.map((id) => fileById.get(id)).filter(Boolean).map((f) => (
                <div key={f!.id} className="relative size-16 rounded-lg overflow-hidden bg-elevated border border-line" title={f!.name}>
                  <FileThumb file={f!} />
                  <button onClick={() => set({ attachedFileIds: d.attachedFileIds.filter((x) => x !== f!.id) })} className="absolute top-0.5 end-0.5 size-5 rounded-full bg-black/70 text-white flex items-center justify-center" aria-label={t('common.delete')}><X className="size-3" /></button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <Toggle checked={d.isPinned} onChange={(v) => set({ isPinned: v })} label={t('ideas.pin')} />
          <Toggle checked={d.isArchived} onChange={(v) => set({ isArchived: v })} label={t('ideas.archive')} />
        </div>
      </div>
      <MediaPicker open={picker} multiple onClose={() => setPicker(false)} categories={['image', 'gif', 'video', 'audio', 'document', 'pdf', 'archive', 'project', 'other']}
        onPick={(fs) => set({ attachedFileIds: [...new Set([...d.attachedFileIds, ...fs.map((f) => f.id)])].slice(0, 50) })} />
    </Modal>
  );
}
