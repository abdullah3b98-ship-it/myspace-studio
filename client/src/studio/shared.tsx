import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toBlob } from 'html-to-image';
import { Search, Check, LockKeyhole } from 'lucide-react';
import { ApiError, api } from '../lib/api';
import { Button, Modal, cx } from '../components/ui';
import { FileThumb } from '../components/FileThumb';
import { useLibrary } from '../context/Library';
import { usePrefs } from '../lib/i18n';
import { formatBytes } from '../lib/format';
import type { Category, FileItem } from '../lib/types';

export const fileSrc = (id: string) => `/api/files/${id}/content`;
export const thumbSrc = (id: string) => `/api/files/${id}/thumb`;
export const uid = () => Math.random().toString(36).slice(2, 10);

/** POST and receive a file (or JSON error). */
export async function fetchBlob(url: string, body?: FormData | object): Promise<{ blob: Blob; name: string | null; info: any }> {
  let r: Response;
  try {
    r = await fetch(url, {
      method: 'POST', credentials: 'same-origin',
      headers: body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : undefined,
      body: body instanceof FormData ? body : JSON.stringify(body ?? {}),
    });
  } catch { throw new ApiError(0, 'network', 'network'); }
  if (!r.ok) {
    let d: any = null; try { d = await r.json(); } catch { /* */ }
    throw new ApiError(r.status, d?.error || `HTTP ${r.status}`, d?.code);
  }
  const cd = r.headers.get('Content-Disposition') || '';
  const m = /filename\*=UTF-8''([^;]+)/i.exec(cd) || /filename="?([^";]+)"?/i.exec(cd);
  const infoH = r.headers.get('X-Studio-Info');
  let info: any = null; try { info = infoH ? JSON.parse(decodeURIComponent(infoH)) : null; } catch { /* */ }
  return { blob: await r.blob(), name: m ? decodeURIComponent(m[1]) : null, info };
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Export endpoint helper: save=true → stores in My Files and returns the file; otherwise downloads. */
export async function runExport(url: string, body: FormData | Record<string, unknown>, fallbackName: string, save: boolean): Promise<{ file?: FileItem; info?: any }> {
  if (save) {
    if (body instanceof FormData) body.set('save', '1'); else body = { ...body, save: true };
    const r = await api('POST', url, body);
    return { file: r.file, info: r.skippedMedia ? { skippedMedia: r.skippedMedia } : null };
  }
  const r = await fetchBlob(url, body);
  downloadBlob(r.blob, r.name || fallbackName);
  return { info: r.info };
}

let fontCss: Promise<string> | null = null;
/** Self-hosted Cairo embedded as a data URL so rasterised Arabic text keeps its font. */
function embedFonts() {
  fontCss ??= fetch('/fonts/Cairo.ttf').then((r) => r.blob()).then((b) => new Promise<string>((res) => {
    const fr = new FileReader(); fr.onload = () => res(`@font-face{font-family:"Cairo";src:url(${fr.result}) format("truetype");font-weight:200 1000;}`); fr.readAsDataURL(b);
  })).catch(() => '');
  return fontCss;
}

/** Rasterise a DOM node to PNG. Elements marked data-noexport are skipped. */
export async function rasterize(node: HTMLElement, opts: { width?: number; height?: number; pixelRatio?: number; background?: string } = {}): Promise<Blob> {
  const b = await toBlob(node, {
    pixelRatio: opts.pixelRatio ?? 1, width: opts.width, height: opts.height, backgroundColor: opts.background, cacheBust: false, fontEmbedCSS: await embedFonts(),
    style: { transform: 'none', margin: '0' },
    filter: (n) => !(n instanceof HTMLElement && n.dataset.noexport !== undefined),
  });
  if (!b) throw new Error('Could not render the page');
  return b;
}

export function imagesForm(blobs: Blob[], fields: Record<string, string | number>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
  blobs.forEach((b, i) => fd.append('images', b, `page-${i + 1}.png`));
  return fd;
}

/** Choose files from the library. */
export function MediaPicker({ open, onClose, onPick, categories, multiple, title }: { open: boolean; onClose: () => void; onPick: (files: FileItem[]) => void; categories: Category[]; multiple?: boolean; title?: ReactNode }) {
  const { t } = usePrefs();
  const { files } = useLibrary();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  useEffect(() => { if (open) { setSel([]); setQ(''); } }, [open]);
  const list = useMemo(() => files.filter((f) => categories.includes(f.category) && (!q || f.name.toLowerCase().includes(q.toLowerCase()))).slice(0, 300), [files, categories, q]);
  const pick = (f: FileItem) => {
    if (f.pin_required) return;
    if (!multiple) { onPick([f]); onClose(); return; }
    setSel((s) => (s.includes(f.id) ? s.filter((x) => x !== f.id) : [...s, f.id]));
  };
  return (
    <Modal open={open} onClose={onClose} size="xl" title={title ?? t('studio.pickFile')}
      footer={multiple ? <><Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" disabled={!sel.length} onClick={() => { onPick(sel.map((id) => files.find((f) => f.id === id)!).filter(Boolean)); onClose(); }}>{t('studio.addSelected', { n: sel.length })}</Button></> : undefined}>
      <div className="relative mb-4">
        <Search className="absolute start-3 top-1/2 -translate-y-1/2 size-4 text-faint" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('browser.search')} className="w-full h-10 rounded-xl bg-panel border border-line ps-9 pe-3 text-sm outline-none focus:border-brand" />
      </div>
      {list.length === 0 ? <p className="text-sm text-muted py-10 text-center">{t('studio.noMatchingFiles')}</p> : (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3 max-h-[55vh] overflow-y-auto p-0.5" data-testid="media-picker">
          {list.map((f) => (
            <button key={f.id} onClick={() => pick(f)} disabled={f.pin_required} title={f.name}
              className={cx('relative text-start rounded-xl border overflow-hidden bg-card transition disabled:opacity-50', sel.includes(f.id) ? 'border-brand ring-2 ring-brand/40' : 'border-line hover:border-brand/50')}>
              <div className="aspect-[4/3] bg-elevated"><FileThumb file={f} /></div>
              <div className="p-1.5"><p className="text-[11px] font-semibold truncate" dir="auto">{f.name}</p><p className="text-[10px] text-faint">{formatBytes(f.size_bytes)}</p></div>
              {sel.includes(f.id) && <span className="absolute top-1.5 end-1.5 size-6 rounded-full bg-brand text-white flex items-center justify-center"><Check className="size-4" /></span>}
              {f.pin_required && <span className="absolute top-1.5 end-1.5 size-6 rounded-full bg-black/60 text-white flex items-center justify-center"><LockKeyhole className="size-3.5" /></span>}
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

/** Debounced autosave for studio projects with optimistic concurrency. */
export function useAutosave(id: string | undefined, payload: unknown, enabled: boolean, initialUpdatedAt: string | undefined, onError: (e: any) => void) {
  const [state, setState] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
  const base = useRef(initialUpdatedAt);
  const first = useRef(true);
  const json = JSON.stringify(payload);
  const last = useRef(json);
  useEffect(() => { base.current = initialUpdatedAt; }, [initialUpdatedAt]);
  useEffect(() => {
    if (!id || !enabled) return;
    if (first.current) { first.current = false; last.current = json; return; }
    if (json === last.current) return;
    setState('dirty');
    const tm = setTimeout(async () => {
      setState('saving');
      try {
        const r = await api('PATCH', `/api/studio/projects/${id}`, { ...(JSON.parse(json) as object), baseUpdatedAt: base.current });
        base.current = r.project.updated_at; last.current = json; setState('saved');
      } catch (e) { setState('error'); onError(e); }
    }, 900);
    return () => clearTimeout(tm);
  }, [id, json, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  const flush = async () => {
    if (!id || json === last.current) return;
    const r = await api('PATCH', `/api/studio/projects/${id}`, { ...(JSON.parse(json) as object), baseUpdatedAt: base.current, force: true });
    base.current = r.project.updated_at; last.current = json; setState('saved');
  };
  return { state, flush };
}

export function SaveState({ state }: { state: 'saved' | 'saving' | 'dirty' | 'error' }) {
  const { t } = usePrefs();
  const c = { saved: 'text-emerald-400', saving: 'text-sky-400', dirty: 'text-amber-400', error: 'text-red-400' }[state];
  return <span className={cx('text-xs font-semibold', c)} data-testid="save-state" data-state={state}>{t(`studio.state.${state}`)}</span>;
}
