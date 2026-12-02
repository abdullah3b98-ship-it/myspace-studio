import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useToast } from './Toast';
import { useT } from '../lib/i18n';

export interface DownloadReq { name: string; url: string; method?: 'GET' | 'POST'; body?: unknown; kind?: 'file' | 'zip' | 'export' | 'rendition'; size?: number }
export interface DownloadItem extends DownloadReq {
  id: string; loaded: number; total: number; speed: number; status: 'downloading' | 'completed' | 'failed' | 'canceled';
  error?: string; startedAt: number; finishedAt?: number;
}
interface Ctx { items: DownloadItem[]; start: (r: DownloadReq) => void; cancel: (id: string) => void; retry: (id: string) => void; remove: (id: string) => void; clear: () => void }
const C = createContext<Ctx>(null as any);
const KEY = 'ms_download_history';

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function DownloadsProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<DownloadItem[]>(() => {
    try {
      const saved: DownloadItem[] = JSON.parse(localStorage.getItem(KEY) || '[]');
      return saved.map((d) => (d.status === 'downloading' ? { ...d, status: 'failed', error: 'interrupted' } : d));
    } catch { return []; }
  });
  const ctrls = useRef(new Map<string, AbortController>());
  const toast = useToast();
  const t = useT();

  useEffect(() => {
    const keep = items.filter((d) => d.status !== 'downloading').slice(0, 100).map(({ body, ...d }) => ({ ...d, body }));
    localStorage.setItem(KEY, JSON.stringify(keep));
  }, [items]);

  const update = useCallback((id: string, p: Partial<DownloadItem>) => setItems((s) => s.map((x) => (x.id === id ? { ...x, ...p } : x))), []);

  const run = useCallback(async (item: DownloadItem) => {
    const ac = new AbortController();
    ctrls.current.set(item.id, ac);
    const t0 = performance.now();
    try {
      const r = await fetch(item.url, {
        method: item.method || 'GET', credentials: 'same-origin', signal: ac.signal,
        headers: item.body ? { 'Content-Type': 'application/json' } : undefined,
        body: item.body ? JSON.stringify(item.body) : undefined,
      });
      if (!r.ok) {
        let msg = `HTTP ${r.status}`;
        try { msg = (await r.json()).error || msg; } catch { /* */ }
        throw new Error(msg);
      }
      const total = Number(r.headers.get('content-length')) || item.size || 0;
      update(item.id, { total });
      const reader = r.body!.getReader();
      const chunks: BlobPart[] = [];
      let loaded = 0; let lastUi = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value as Uint8Array<ArrayBuffer>); loaded += value.byteLength;
        const now = performance.now();
        if (now - lastUi > 150) {
          lastUi = now;
          update(item.id, { loaded, speed: loaded / Math.max(0.001, (now - t0) / 1000) });
        }
      }
      const blob = new Blob(chunks, { type: r.headers.get('content-type') || 'application/octet-stream' });
      saveBlob(blob, item.name);
      update(item.id, { loaded, total: loaded, status: 'completed', finishedAt: Date.now(), speed: loaded / Math.max(0.001, (performance.now() - t0) / 1000) });
    } catch (e: any) {
      if (ac.signal.aborted) update(item.id, { status: 'canceled', finishedAt: Date.now() });
      else { update(item.id, { status: 'failed', error: e.message, finishedAt: Date.now() }); toast(`${t('dl.failed')}: ${item.name}`, 'error'); }
    } finally {
      ctrls.current.delete(item.id);
    }
  }, [update, toast, t]);

  const start = useCallback((r: DownloadReq) => {
    const item: DownloadItem = { ...r, id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, loaded: 0, total: r.size || 0, speed: 0, status: 'downloading', startedAt: Date.now() };
    setItems((s) => [item, ...s]);
    toast(t('dl.started', { name: r.name }), 'info');
    run(item);
  }, [run, toast, t]);

  const cancel = useCallback((id: string) => ctrls.current.get(id)?.abort(), []);
  const retry = useCallback((id: string) => {
    const it = items.find((x) => x.id === id);
    if (!it) return;
    const fresh: DownloadItem = { ...it, loaded: 0, speed: 0, status: 'downloading', error: undefined, startedAt: Date.now(), finishedAt: undefined };
    setItems((s) => s.map((x) => (x.id === id ? fresh : x)));
    run(fresh);
  }, [items, run]);
  const remove = useCallback((id: string) => setItems((s) => s.filter((x) => x.id !== id)), []);
  const clear = useCallback(() => setItems((s) => s.filter((x) => x.status === 'downloading')), []);

  return <C.Provider value={{ items, start, cancel, retry, remove, clear }}>{children}</C.Provider>;
}
export const useDownloads = () => useContext(C);
