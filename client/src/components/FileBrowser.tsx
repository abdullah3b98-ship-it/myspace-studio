import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Search, LayoutGrid, List, MoreVertical, Download, FileOutput, FolderInput, Copy, Star, Tag, Trash2, X, Eye, Pencil, Link2, Film, Info,
  Folder as FolderIcon, UploadCloud, CheckSquare, Square, Images, ListMusic, Globe, Lock, SlidersHorizontal, CopyCheck, FolderArchive, CheckCheck, Unlock, KeyRound, LockKeyhole,
} from 'lucide-react';
import { Button, IconButton, Menu, Select, Segmented, Badge, cx, type MenuItem } from './ui';
import { FileThumb } from './FileThumb';
import { useActions } from '../context/Actions';
import { useLibrary } from '../context/Library';
import { useUploads } from '../context/Uploads';
import { usePrefs } from '../lib/i18n';
import { CATEGORIES, CATEGORY_META, formatBytes, formatDate, formatDuration } from '../lib/format';
import type { Category, FileItem, Folder } from '../lib/types';

type Sort = 'date-desc' | 'date-asc' | 'name-asc' | 'name-desc' | 'size-desc' | 'size-asc';

export interface FileBrowserProps {
  files: FileItem[];
  folders?: Folder[];
  onOpenFolder?: (f: Folder) => void;
  uploadFolderId?: string | null;
  allowUpload?: boolean;
  allowNewFolder?: boolean;
  categories?: Category[];
  empty: { icon: ReactNode; title: string; desc?: string };
  storageKey?: string;
  extraFileActions?: (f: FileItem) => MenuItem[];
  toolbarExtra?: ReactNode;
  defaultView?: 'grid' | 'list';
}

export function FileBrowser({ files, folders = [], onOpenFolder, uploadFolderId = null, allowUpload, allowNewFolder, categories, empty, storageKey = 'default', extraFileActions, toolbarExtra, defaultView = 'grid' }: FileBrowserProps) {
  const { t, lang } = usePrefs();
  const a = useActions();
  const { tags, tagById, files: allFiles } = useLibrary();
  const uploads = useUploads();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('');
  const [tag, setTag] = useState<string>('');
  const [favOnly, setFavOnly] = useState(false);
  const [dupOnly, setDupOnly] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [sort, setSort] = useState<Sort>(() => (localStorage.getItem(`ms_sort_${storageKey}`) as Sort) || 'date-desc');
  const [view, setView] = useState<'grid' | 'list'>(() => (localStorage.getItem(`ms_view_${storageKey}`) as any) || defaultView);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { localStorage.setItem(`ms_sort_${storageKey}`, sort); }, [sort, storageKey]);
  useEffect(() => { localStorage.setItem(`ms_view_${storageKey}`, view); }, [view, storageKey]);
  useEffect(() => { setSel(new Set()); }, [uploadFolderId, storageKey]);

  const dupHashes = useMemo(() => {
    const c = new Map<string, number>();
    for (const f of allFiles) if (f.sha256_hash) c.set(f.sha256_hash, (c.get(f.sha256_hash) ?? 0) + 1);
    return new Set([...c].filter(([, n]) => n > 1).map(([h]) => h));
  }, [allFiles]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let out = files.filter((f) =>
      (!needle || f.name.toLowerCase().includes(needle) || f.notes.toLowerCase().includes(needle) || f.tag_ids.some((id) => tagById.get(id)?.name.toLowerCase().includes(needle))) &&
      (!cat || f.category === cat) && (!tag || f.tag_ids.includes(tag)) && (!favOnly || f.is_favorite) && (!dupOnly || (f.sha256_hash && dupHashes.has(f.sha256_hash))));
    const [key, dirn] = sort.split('-');
    const m = dirn === 'asc' ? 1 : -1;
    out = [...out].sort((x, y) => m * (key === 'name' ? x.name.localeCompare(y.name, lang) : key === 'size' ? x.size_bytes - y.size_bytes : +new Date(x.created_at) - +new Date(y.created_at)));
    return out;
  }, [files, q, cat, tag, favOnly, dupOnly, sort, lang, tagById, dupHashes]);

  const shownFolders = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (cat || tag || favOnly || dupOnly) return [];
    return folders.filter((f) => !needle || f.name.toLowerCase().includes(needle)).sort((x, y) => x.name.localeCompare(y.name, lang));
  }, [folders, q, cat, tag, favOnly, dupOnly, lang]);

  const selFiles = filtered.filter((f) => sel.has(f.id));
  const selFolders = shownFolders.filter((f) => sel.has(f.id));
  const selecting = sel.size > 0;
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allSelected = filtered.length + shownFolders.length > 0 && sel.size === filtered.length + shownFolders.length;
  const clear = () => setSel(new Set());

  const fileMenu = (f: FileItem): MenuItem[] => [
    { label: t('action.open'), icon: <Eye />, onClick: () => a.openViewer(filtered, filtered.indexOf(f)) },
    { label: t('common.download'), icon: <Download />, onClick: () => a.download(f) },
    { label: t('action.quality'), icon: <Film />, onClick: () => a.quality(f), hidden: f.category !== 'video' },
    { label: t('action.export'), icon: <FileOutput />, onClick: () => a.exportFiles([f]), hidden: !['image', 'gif', 'video', 'audio'].includes(f.category) },
    { label: t('action.share'), icon: <Link2 />, onClick: () => a.share(f) },
    { divider: true, label: '', onClick: () => {} },
    { label: t('action.rename'), icon: <Pencil />, onClick: () => a.rename(f), hidden: !!f.locked_effective },
    { label: t('action.move'), icon: <FolderInput />, onClick: () => a.move([f]), hidden: !!f.locked_effective },
    { label: t('action.copy'), icon: <Copy />, onClick: () => a.copy([f]) },
    { label: f.is_favorite ? t('action.unfavorite') : t('action.favorite'), icon: <Star />, onClick: () => a.favorite([f]) },
    { label: t('action.tags'), icon: <Tag />, onClick: () => a.tags([f]) },
    { label: t('lock.enterPin'), icon: <KeyRound />, onClick: () => f.pin_target && a.requirePin(f.pin_target), hidden: !f.pin_required },
    { label: t('lock.lock'), icon: <Lock />, onClick: () => a.lock([{ kind: 'file', item: f }]), hidden: !!f.is_locked },
    { label: t('lock.unlock'), icon: <Unlock />, onClick: () => a.unlock({ kind: 'file', item: f }), hidden: !f.is_locked },
    { label: t('coll.addToAlbum'), icon: <Images />, onClick: () => a.addTo('albums', [f]), hidden: !['image', 'gif', 'video'].includes(f.category) },
    { label: t('coll.addToPlaylist'), icon: <ListMusic />, onClick: () => a.addTo('playlists', [f]), hidden: !['audio', 'video'].includes(f.category) },
    { label: t('action.details'), icon: <Info />, onClick: () => a.details(f) },
    ...(extraFileActions?.(f) ?? []),
    { divider: true, label: '', onClick: () => {} },
    { label: t('action.trash'), icon: <Trash2 />, onClick: () => a.trash([f]), danger: true, hidden: !!f.locked_effective },
  ];
  const folderMenu = (f: Folder): MenuItem[] => [
    { label: t('action.open'), icon: <FolderIcon />, onClick: () => openFolder(f) },
    { label: t('action.downloadZip'), icon: <FolderArchive />, onClick: () => a.downloadFolder(f) },
    { label: t('action.rename'), icon: <Pencil />, onClick: () => a.renameFolder(f), hidden: !!f.locked_effective },
    { label: t('action.move'), icon: <FolderInput />, onClick: () => a.move([], [f]), hidden: !!f.locked_effective },
    { label: t('lock.enterPin'), icon: <KeyRound />, onClick: () => f.pin_target && a.requirePin(f.pin_target), hidden: !f.pin_required },
    { label: t('lock.lock'), icon: <Lock />, onClick: () => a.lock([{ kind: 'folder', item: f }]), hidden: !!f.is_locked },
    { label: t('lock.unlock'), icon: <Unlock />, onClick: () => a.unlock({ kind: 'folder', item: f }), hidden: !f.is_locked },
    { label: t('action.copy'), icon: <Copy />, onClick: () => a.copy([], f) },
    { divider: true, label: '', onClick: () => {} },
    { label: t('action.trash'), icon: <Trash2 />, onClick: () => a.trash([], [f]), danger: true, hidden: !!f.locked_effective },
  ];

  const openFolder = async (f: Folder) => { if (f.pin_required && f.pin_target && !(await a.requirePin(f.pin_target))) return; onOpenFolder?.(f); };
  const tagCounts = useMemo(() => { const c = new Map<string, number>(); for (const f of files) for (const id of f.tag_ids) c.set(id, (c.get(id) ?? 0) + 1); return c; }, [files]);
  const usedTags = tags.filter((tg) => tagCounts.has(tg.id));
  const lockBadge = (it: { is_locked?: boolean; has_pin?: boolean; locked_effective?: boolean; pin_required?: boolean }) => (it.locked_effective || it.has_pin) ? (
    <span className="size-7 rounded-lg bg-black/55 backdrop-blur flex items-center justify-center" title={it.pin_required ? t('lock.pinProtected') : t('lock.lockedBadge')} data-testid="lock-badge">
      {it.has_pin || it.pin_required ? <LockKeyhole className="size-3.5 text-violet-300" /> : <Lock className="size-3.5 text-sky-300" />}
    </span>
  ) : null;

  const onItemClick = (e: React.MouseEvent, id: string, open: () => void) => {
    if (selecting || e.ctrlKey || e.metaKey || e.shiftKey) { e.preventDefault(); toggle(id); } else open();
  };

  const dropHandlers = allowUpload ? {
    onDragEnter: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) { dragDepth.current++; setDragging(true); } },
    onDragLeave: () => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false); },
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); dragDepth.current = 0; setDragging(false); if (e.dataTransfer.files.length) uploads.upload(e.dataTransfer.files, uploadFolderId); },
  } : {};

  const count = filtered.length + shownFolders.length;
  const catOptions = categories ?? CATEGORIES;
  const activeFilters = [cat, tag, favOnly, dupOnly].filter(Boolean).length;

  return (
    <div className="relative min-h-[50vh]" {...dropHandlers}>
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[180px] max-w-md">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 size-4 text-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('browser.search')} className="w-full h-10 rounded-xl bg-panel border border-line ps-9 pe-3 text-sm outline-none focus:border-brand" />
          {q && <button onClick={() => setQ('')} className="absolute end-2 top-1/2 -translate-y-1/2 text-faint hover:text-fg"><X className="size-4" /></button>}
        </div>
        <Button variant={showFilters || activeFilters ? 'outline' : 'ghost'} size="md" icon={<SlidersHorizontal className="size-4" />} onClick={() => setShowFilters((s) => !s)}>
          {t('browser.filters')}{activeFilters ? <Badge color="#3b82f6">{activeFilters}</Badge> : null}
        </Button>
        <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={t('browser.sort')}>
          <option value="date-desc">{t('sort.newest')}</option><option value="date-asc">{t('sort.oldest')}</option>
          <option value="name-asc">{t('sort.nameAsc')}</option><option value="name-desc">{t('sort.nameDesc')}</option>
          <option value="size-desc">{t('sort.largest')}</option><option value="size-asc">{t('sort.smallest')}</option>
        </Select>
        <Segmented value={view} onChange={setView} options={[{ value: 'grid', label: <LayoutGrid className="size-4" />, title: t('browser.grid') }, { value: 'list', label: <List className="size-4" />, title: t('browser.list') }]} />
        {toolbarExtra}
        {allowNewFolder && <Button variant="secondary" icon={<FolderIcon className="size-4" />} onClick={() => a.newFolder(uploadFolderId)} className="hidden sm:inline-flex">{t('folder.new')}</Button>}
        {allowUpload && (
          <>
            <input ref={input} type="file" multiple hidden onChange={(e) => { if (e.target.files) uploads.upload(e.target.files, uploadFolderId); e.target.value = ''; }} />
            <Button variant="primary" icon={<UploadCloud className="size-4" />} onClick={() => input.current?.click()}>{t('action.upload')}</Button>
          </>
        )}
      </div>
      {usedTags.length > 0 && (
        <div className="flex items-center gap-2 mb-4 overflow-x-auto pb-1 -mx-1 px-1" role="toolbar" aria-label={t('action.tags')} data-testid="tag-chips">
          <Tag className="size-4 text-faint shrink-0" />
          <button onClick={() => setTag('')} className={cx('h-8 px-3 rounded-full border text-xs font-semibold whitespace-nowrap transition', !tag ? 'border-brand bg-brand/15 text-brand' : 'border-line text-muted hover:text-fg hover:bg-elevated')}>{t('browser.allTags')}</button>
          {usedTags.map((tg) => (
            <button key={tg.id} onClick={() => setTag(tag === tg.id ? '' : tg.id)} aria-pressed={tag === tg.id}
              className={cx('h-8 px-3 rounded-full border text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 transition', tag === tg.id ? 'text-white' : 'border-line text-muted hover:text-fg hover:bg-elevated')}
              style={tag === tg.id ? { background: tg.color, borderColor: tg.color } : undefined}>
              <span className="size-2 rounded-full" style={{ background: tag === tg.id ? '#fff' : tg.color }} />#{tg.name}<span className="opacity-70">{tagCounts.get(tg.id)}</span>
            </button>
          ))}
        </div>
      )}
      {showFilters && (
        <div className="flex flex-wrap items-center gap-3 mb-4 p-3 rounded-xl border border-line bg-panel anim-in">
          {catOptions.length > 1 && (
            <Select value={cat} onChange={(e) => setCat(e.target.value)} aria-label={t('browser.type')}>
              <option value="">{t('browser.allTypes')}</option>{catOptions.map((c) => <option key={c} value={c}>{t(`cat.${c}`)}</option>)}
            </Select>
          )}
          <Select value={tag} onChange={(e) => setTag(e.target.value)} aria-label={t('action.tags')}>
            <option value="">{t('browser.allTags')}</option>{tags.map((tg) => <option key={tg.id} value={tg.id}>#{tg.name}</option>)}
          </Select>
          <label className="inline-flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" checked={favOnly} onChange={(e) => setFavOnly(e.target.checked)} className="accent-blue-500 size-4" />{t('browser.favOnly')}</label>
          <label className="inline-flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" checked={dupOnly} onChange={(e) => setDupOnly(e.target.checked)} className="accent-blue-500 size-4" />{t('browser.dupOnly')}</label>
          <Button size="sm" variant="ghost" icon={<CopyCheck className="size-4" />} onClick={a.duplicates}>{t('dupes.title')}</Button>
          {activeFilters > 0 && <Button size="sm" variant="ghost" onClick={() => { setCat(''); setTag(''); setFavOnly(false); setDupOnly(false); }}>{t('browser.clearFilters')}</Button>}
        </div>
      )}

      {/* selection bar */}
      {selecting && (
        <div className="sticky top-16 z-20 mb-4 flex flex-wrap items-center gap-1.5 rounded-2xl border border-brand/40 bg-panel/95 backdrop-blur p-2 shadow-xl anim-in">
          <IconButton label={t('common.clear')} onClick={clear}><X className="size-4" /></IconButton>
          <span className="text-sm font-semibold me-2">{t('browser.selected', { n: sel.size })}</span>
          <IconButton label={allSelected ? t('browser.unselectAll') : t('browser.selectAll')} onClick={() => setSel(allSelected ? new Set() : new Set([...filtered.map((f) => f.id), ...shownFolders.map((f) => f.id)]))}><CheckCheck className="size-4" /></IconButton>
          <div className="flex-1" />
          <Button size="sm" variant="ghost" icon={<Download className="size-4" />} onClick={() => { if (selFiles.length === 1 && !selFolders.length) a.download(selFiles[0]); else a.downloadZip(selFiles.map((f) => f.id), selFolders.map((f) => f.id)); }}>
            {selFiles.length === 1 && !selFolders.length ? t('common.download') : t('action.downloadZip')}
          </Button>
          {selFiles.length > 0 && <Button size="sm" variant="ghost" icon={<FileOutput className="size-4" />} onClick={() => a.exportFiles(selFiles)}>{t('action.export')}</Button>}
          <Button size="sm" variant="ghost" icon={<FolderInput className="size-4" />} onClick={() => { a.move(selFiles, selFolders); clear(); }}>{t('action.move')}</Button>
          {selFiles.length > 0 && !selFolders.length && <Button size="sm" variant="ghost" icon={<Copy className="size-4" />} onClick={() => { a.copy(selFiles); clear(); }}>{t('action.copy')}</Button>}
          {selFiles.length > 0 && <Button size="sm" variant="outline" icon={<Tag className="size-4" />} onClick={() => a.tags(selFiles)}>{t('action.tags')}</Button>}
          <Button size="sm" variant="ghost" icon={<Lock className="size-4" />} onClick={() => a.lock([...selFiles.filter((f) => !f.is_locked).map((item) => ({ kind: 'file' as const, item })), ...selFolders.filter((f) => !f.is_locked).map((item) => ({ kind: 'folder' as const, item }))])}>{t('lock.lock')}</Button>
          {selFiles.length > 0 && (
            <Menu trigger={(open) => <Button size="sm" variant="ghost" icon={<MoreVertical className="size-4" />} onClick={open}>{t('common.more')}</Button>} items={[
              { label: t('action.favorite'), icon: <Star />, onClick: () => a.favorite(selFiles, true) },
              { label: t('action.unfavorite'), icon: <Star />, onClick: () => a.favorite(selFiles, false) },
              { label: t('action.tags'), icon: <Tag />, onClick: () => a.tags(selFiles) },
              { label: t('coll.addToAlbum'), icon: <Images />, onClick: () => a.addTo('albums', selFiles) },
              { label: t('coll.addToPlaylist'), icon: <ListMusic />, onClick: () => a.addTo('playlists', selFiles) },
              { label: t('action.makePublic'), icon: <Globe />, onClick: () => a.setPublic(selFiles, true) },
              { label: t('action.makePrivate'), icon: <Lock />, onClick: () => a.setPublic(selFiles, false) },
            ]} />
          )}
          <Button size="sm" variant="ghost" className="text-red-400" icon={<Trash2 className="size-4" />} onClick={async () => { if (await a.trash(selFiles, selFolders)) clear(); }}>{t('action.trash')}</Button>
        </div>
      )}

      {count === 0 ? (
        <div className="rounded-2xl border border-dashed border-line">
          <div className="flex flex-col items-center justify-center text-center py-16 px-6 anim-in">
            <div className="size-16 rounded-2xl bg-elevated flex items-center justify-center text-brand mb-4">{q || activeFilters ? <Search className="size-7" /> : empty.icon}</div>
            <h3 className="text-lg font-bold">{q || activeFilters ? t('browser.noResults') : empty.title}</h3>
            {!(q || activeFilters) && empty.desc && <p className="text-sm text-muted mt-1 max-w-md">{empty.desc}</p>}
            {allowUpload && !(q || activeFilters) && <Button className="mt-5" variant="primary" icon={<UploadCloud className="size-4" />} onClick={() => input.current?.click()}>{t('action.upload')}</Button>}
          </div>
        </div>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3 sm:gap-4">
          {shownFolders.map((f) => (
            <div key={f.id} onClick={(e) => onItemClick(e, f.id, () => openFolder(f))}
              className={cx('group relative rounded-2xl border bg-card p-4 cursor-pointer transition hover:-translate-y-0.5 hover:shadow-xl hover:shadow-black/20 anim-in', sel.has(f.id) ? 'border-brand ring-2 ring-brand/30' : 'border-line hover:border-brand/40')}>
              <div className="flex items-start justify-between">
                <span className="relative"><FolderIcon className="size-10" style={{ color: f.color }} fill={`${f.color}30`} strokeWidth={1.5} />{(f.locked_effective || f.has_pin) && <span className="absolute -bottom-1 -end-1 scale-75">{lockBadge(f)}</span>}</span>
                <div className="flex items-center opacity-100 sm:opacity-0 group-hover:opacity-100 transition">
                  <IconButton label={t('common.select')} onClick={(e) => { e.stopPropagation(); toggle(f.id); }}>{sel.has(f.id) ? <CheckSquare className="size-4 text-brand" /> : <Square className="size-4" />}</IconButton>
                  <Menu trigger={(open) => <IconButton label={t('common.more')} onClick={open}><MoreVertical className="size-4" /></IconButton>} items={folderMenu(f)} />
                </div>
              </div>
              <p className="mt-3 font-semibold text-sm truncate" dir="auto">{f.name}</p>
              <p className="text-xs text-faint">{formatDate(f.updated_at, lang)}</p>
            </div>
          ))}
          {filtered.map((f, i) => (
            <div key={f.id} onClick={(e) => onItemClick(e, f.id, () => a.openViewer(filtered, i))}
              className={cx('group relative rounded-2xl border bg-card overflow-hidden cursor-pointer transition hover:-translate-y-0.5 hover:shadow-xl hover:shadow-black/20 anim-in', sel.has(f.id) ? 'border-brand ring-2 ring-brand/30' : 'border-line hover:border-brand/40')}>
              <div className="aspect-[4/3] bg-elevated overflow-hidden"><FileThumb file={f} preview /></div>
              <button onClick={(e) => { e.stopPropagation(); toggle(f.id); }} aria-label={t('common.select')}
                className={cx('absolute top-2 start-2 size-7 rounded-lg flex items-center justify-center backdrop-blur transition', sel.has(f.id) ? 'bg-brand text-white opacity-100' : 'bg-black/50 text-white opacity-100 sm:opacity-0 group-hover:opacity-100')}>
                {sel.has(f.id) ? <CheckSquare className="size-4" /> : <Square className="size-4" />}
              </button>
              <div className="absolute top-2 end-2 flex gap-1">
                {f.is_favorite && <span className="size-7 rounded-lg bg-black/50 backdrop-blur flex items-center justify-center"><Star className="size-3.5 text-amber-400 fill-amber-400" /></span>}
                {f.is_public && <span className="size-7 rounded-lg bg-black/50 backdrop-blur flex items-center justify-center"><Globe className="size-3.5 text-emerald-400" /></span>}
                {lockBadge(f)}
              </div>
              <div className="p-3 flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold truncate" dir="auto" title={f.name}>{f.name}</p>
                  <p className="text-xs text-faint mt-0.5">{formatBytes(f.size_bytes)}</p>
                  {f.tag_ids.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {f.tag_ids.slice(0, 3).map((id) => tagById.get(id)).filter(Boolean).map((tg) => (
                        <button key={tg!.id} onClick={(e) => { e.stopPropagation(); setTag(tg!.id); }} className="max-w-full truncate text-[10px] font-semibold rounded-full px-1.5 py-0.5" style={{ background: `${tg!.color}26`, color: tg!.color }}>#{tg!.name}</button>
                      ))}
                      {f.tag_ids.length > 3 && <span className="text-[10px] text-faint">+{f.tag_ids.length - 3}</span>}
                    </div>
                  )}
                </div>
                <IconButton label={t('action.tags')} onClick={(e) => { e.stopPropagation(); a.tags([f]); }} className="-mt-1"><Tag className="size-4" /></IconButton>
                <Menu trigger={(open) => <IconButton label={t('common.more')} onClick={open} className="-me-1.5 -mt-1"><MoreVertical className="size-4" /></IconButton>} items={fileMenu(f)} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-line bg-card overflow-hidden">
          <div className="hidden md:grid grid-cols-[32px_1fr_110px_100px_140px_40px] gap-3 px-4 py-2.5 text-xs font-semibold text-faint border-b border-line">
            <span /><span>{t('common.name')}</span><span>{t('browser.type')}</span><span>{t('details.size')}</span><span>{t('details.uploaded')}</span><span />
          </div>
          {shownFolders.map((f) => (
            <div key={f.id} onClick={(e) => onItemClick(e, f.id, () => openFolder(f))} className={cx('grid grid-cols-[32px_1fr_40px] md:grid-cols-[32px_1fr_110px_100px_140px_40px] gap-3 items-center px-4 py-2.5 border-b border-line last:border-0 cursor-pointer hover:bg-elevated/60', sel.has(f.id) && 'bg-brand/10')}>
              <button onClick={(e) => { e.stopPropagation(); toggle(f.id); }}>{sel.has(f.id) ? <CheckSquare className="size-4 text-brand" /> : <Square className="size-4 text-faint" />}</button>
              <span className="flex items-center gap-3 min-w-0"><FolderIcon className="size-5 shrink-0" style={{ color: f.color }} fill={`${f.color}30`} /><span className="truncate text-sm font-medium" dir="auto">{f.name}</span></span>
              <span className="hidden md:block text-xs text-muted">{t('common.folder')}</span><span className="hidden md:block text-xs text-muted">—</span>
              <span className="hidden md:block text-xs text-muted">{formatDate(f.updated_at, lang)}</span>
              <Menu trigger={(open) => <IconButton label={t('common.more')} onClick={open}><MoreVertical className="size-4" /></IconButton>} items={folderMenu(f)} />
            </div>
          ))}
          {filtered.map((f, i) => {
            const Icon = CATEGORY_META[f.category].icon;
            return (
              <div key={f.id} onClick={(e) => onItemClick(e, f.id, () => a.openViewer(filtered, i))} className={cx('grid grid-cols-[32px_1fr_40px] md:grid-cols-[32px_1fr_110px_100px_140px_40px] gap-3 items-center px-4 py-2 border-b border-line last:border-0 cursor-pointer hover:bg-elevated/60', sel.has(f.id) && 'bg-brand/10')}>
                <button onClick={(e) => { e.stopPropagation(); toggle(f.id); }}>{sel.has(f.id) ? <CheckSquare className="size-4 text-brand" /> : <Square className="size-4 text-faint" />}</button>
                <span className="flex items-center gap-3 min-w-0">
                  <span className="size-9 rounded-lg overflow-hidden bg-elevated shrink-0">{f.has_thumb ? <FileThumb file={{ ...f, category: f.category === 'video' ? 'image' : f.category }} /> : <span className="size-full flex items-center justify-center"><Icon className="size-4" style={{ color: CATEGORY_META[f.category].color }} /></span>}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium" dir="auto">{f.name}</span>
                    <span className="flex items-center gap-1.5 text-[11px] text-faint">
                      <span className="md:hidden">{formatBytes(f.size_bytes)}</span>
                      {f.duration_seconds ? <span dir="ltr">{formatDuration(f.duration_seconds)}</span> : null}
                      {f.is_favorite && <Star className="size-3 text-amber-400 fill-amber-400" />}{f.is_public && <Globe className="size-3 text-emerald-400" />}{(f.locked_effective || f.has_pin) && (f.has_pin || f.pin_required ? <LockKeyhole className="size-3 text-violet-400" /> : <Lock className="size-3 text-sky-400" />)}
                      {f.tag_ids.map((id) => tagById.get(id)).filter(Boolean).map((tg) => <span key={tg!.id} style={{ color: tg!.color }}>#{tg!.name}</span>)}
                    </span>
                  </span>
                </span>
                <span className="hidden md:block text-xs text-muted">{t(`cat.${f.category}`)}</span>
                <span className="hidden md:block text-xs text-muted">{formatBytes(f.size_bytes)}</span>
                <span className="hidden md:block text-xs text-muted">{formatDate(f.created_at, lang)}</span>
                <Menu trigger={(open) => <IconButton label={t('common.more')} onClick={open}><MoreVertical className="size-4" /></IconButton>} items={fileMenu(f)} />
              </div>
            );
          })}
        </div>
      )}
      <p className="text-xs text-faint mt-3">{t('browser.count', { n: filtered.length })}{shownFolders.length ? ` · ${t('browser.folderCount', { n: shownFolders.length })}` : ''} · {formatBytes(filtered.reduce((s, f) => s + f.size_bytes, 0))}</p>

      {dragging && (
        <div className="absolute inset-0 z-30 rounded-2xl border-2 border-dashed border-brand bg-brand/10 backdrop-blur-sm flex flex-col items-center justify-center pointer-events-none anim-in">
          <UploadCloud className="size-14 text-brand mb-3" />
          <p className="text-lg font-bold">{t('upload.dropHere')}</p>
        </div>
      )}
    </div>
  );
}
