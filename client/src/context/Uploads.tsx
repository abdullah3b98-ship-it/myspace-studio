import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { post, del, xhrUpload, get, ApiError } from '../lib/api';
import { useLibrary } from './Library';
import { useToast } from './Toast';
import { useT } from '../lib/i18n';

export interface UploadItem {
  id: string; name: string; size: number; loaded: number; speed: number; folderId: string | null;
  status: 'queued' | 'uploading' | 'processing' | 'done' | 'error' | 'canceled'; error?: string; duplicate?: boolean;
}
interface Ctx { items: UploadItem[]; upload: (files: File[] | FileList, folderId: string | null) => void; cancel: (id: string) => void; retry: (id: string) => void; clearDone: () => void }
const C = createContext<Ctx>(null as any);

const DIRECT_LIMIT = 8 * 1024 * 1024;
const CONCURRENCY = 2;

export function UploadsProvider({ children }: { children: ReactNode }) {
  const [items, setItemsState] = useState<UploadItem[]>([]);
  const itemsRef = useRef<UploadItem[]>([]);
  const setItems = useCallback((fn: (s: UploadItem[]) => UploadItem[]) => { itemsRef.current = fn(itemsRef.current); setItemsState(itemsRef.current); }, []);
  const files = useRef(new Map<string, File>());
  const controllers = useRef(new Map<string, AbortController>());
  const active = useRef(0);
  const cfg = useRef<{ maxUploadBytes: number } | null>(null);
  const { refresh } = useLibrary();
  const toast = useToast();
  const t = useT();
  const pending = useRef(0);

  useEffect(() => { get('/api/config').then((c) => (cfg.current = c)).catch(() => {}); }, []);

  const update = useCallback((id: string, p: Partial<UploadItem>) => setItems((s) => s.map((x) => (x.id === id ? { ...x, ...p } : x))), [setItems]);

  const runOne = useCallback(async (item: UploadItem) => {
    const file = files.current.get(item.id)!;
    const ac = new AbortController();
    controllers.current.set(item.id, ac);
    const t0 = performance.now();
    let base = 0;
    const onProg = (loaded: number) => {
      const total = base + loaded;
      const secs = (performance.now() - t0) / 1000;
      update(item.id, { loaded: Math.min(total, item.size), speed: secs > 0.3 ? total / secs : 0, status: total >= item.size ? 'processing' : 'uploading' });
    };
    update(item.id, { status: 'uploading', error: undefined, loaded: 0 });
    try {
      if (cfg.current && item.size > cfg.current.maxUploadBytes) throw new ApiError(413, t('upload.tooLarge', { max: Math.round(cfg.current.maxUploadBytes / 1048576) }));
      let result: any;
      if (item.size <= DIRECT_LIMIT) {
        const fd = new FormData();
        fd.append('folderId', item.folderId ?? '');
        fd.append('files', file, file.name);
        const r = await xhrUpload('/api/uploads', fd, (l) => onProg(Math.min(l, item.size)), ac.signal);
        result = r.files[0];
      } else {
        const init = await post<{ uploadId: string; chunkSize: number; totalChunks: number }>('/api/uploads/init', { name: file.name, size: file.size, mimeType: file.type, folderId: item.folderId });
        ac.signal.addEventListener('abort', () => { del(`/api/uploads/${init.uploadId}`).catch(() => {}); }, { once: true });
        for (let i = 0; i < init.totalChunks; i++) {
          const blob = file.slice(i * init.chunkSize, Math.min(file.size, (i + 1) * init.chunkSize));
          for (let attempt = 1; ; attempt++) {
            try {
              const fd = new FormData();
              fd.append('uploadId', init.uploadId); fd.append('index', String(i)); fd.append('chunk', blob, 'chunk');
              await xhrUpload('/api/uploads/chunk', fd, (l) => onProg(l), ac.signal);
              break;
            } catch (e: any) {
              if (ac.signal.aborted || attempt >= 3 || (e.status && e.status < 500 && e.status !== 0)) throw e;
              await new Promise((r) => setTimeout(r, 800 * attempt));
            }
          }
          base += blob.size;
        }
        update(item.id, { status: 'processing', loaded: item.size });
        result = (await post('/api/uploads/complete', { uploadId: init.uploadId })).file;
      }
      update(item.id, { status: 'done', loaded: item.size, duplicate: (result?.duplicate_count ?? 0) > 0 });
      files.current.delete(item.id);
    } catch (e: any) {
      if (ac.signal.aborted) update(item.id, { status: 'canceled' });
      else update(item.id, { status: 'error', error: e.message === 'network' ? t('err.network') : e.message });
    } finally {
      controllers.current.delete(item.id);
    }
  }, [update, t]);

  const pump = useCallback(() => {
    const queued = itemsRef.current.filter((x) => x.status === 'queued');
    for (const q of queued) {
      if (active.current >= CONCURRENCY) break;
      active.current++;
      update(q.id, { status: 'uploading' });
      runOne(q).finally(() => {
        active.current--;
        pending.current--;
        if (pending.current <= 0) {
          pending.current = 0;
          refresh();
          const done = itemsRef.current.filter((x) => x.status === 'done').length;
          const failed = itemsRef.current.filter((x) => x.status === 'error').length;
          if (done) toast(t('upload.doneToast', { n: done }), 'success');
          if (failed) toast(t('upload.failedToast', { n: failed }), 'error');
        }
        setTimeout(pump, 0);
      });
    }
  }, [runOne, refresh, toast, t, update]);

  const upload = useCallback((list: File[] | FileList, folderId: string | null) => {
    const arr = Array.from(list);
    if (!arr.length) return;
    const add: UploadItem[] = arr.map((f) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      files.current.set(id, f);
      return { id, name: f.name, size: f.size, loaded: 0, speed: 0, folderId, status: 'queued' };
    });
    pending.current += add.length;
    setItems((s) => [...s.filter((x) => x.status !== 'done' && x.status !== 'canceled'), ...add]);
    setTimeout(pump, 0);
  }, [pump, setItems]);

  const cancel = useCallback((id: string) => {
    const c = controllers.current.get(id);
    if (c) c.abort();
    else setItems((s) => s.map((x) => {
      if (x.id === id && x.status === 'queued') { pending.current--; return { ...x, status: 'canceled' }; }
      return x;
    }));
  }, []);

  const retry = useCallback((id: string) => {
    if (!files.current.has(id)) return;
    pending.current++;
    setItems((s) => s.map((x) => (x.id === id ? { ...x, status: 'queued', error: undefined, loaded: 0 } : x)));
    setTimeout(pump, 0);
  }, [pump]);

  const clearDone = useCallback(() => setItems((s) => s.filter((x) => x.status === 'uploading' || x.status === 'queued' || x.status === 'processing')), []);

  return <C.Provider value={{ items, upload, cancel, retry, clearDone }}>{children}</C.Provider>;
}
export const useUploads = () => useContext(C);
