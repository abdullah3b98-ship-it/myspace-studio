import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { get, post, del } from '../lib/api';
import type { Job } from '../lib/types';
import { useAuth } from './Auth';
import { useLibrary } from './Library';
import { useToast } from './Toast';
import { useT } from '../lib/i18n';

interface Ctx { jobs: Job[]; refresh: () => Promise<void>; cancel: (id: string) => Promise<void>; retry: (id: string) => Promise<void>; remove: (id: string) => Promise<void>; clear: () => Promise<void>; track: () => void; onComplete: (fn: (j: Job) => void) => () => void }
const C = createContext<Ctx>(null as any);

export function JobsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [jobs, setJobs] = useState<Job[]>([]);
  const prev = useRef(new Map<string, string>());
  const listeners = useRef(new Set<(j: Job) => void>());
  const toast = useToast();
  const t = useT();
  const [tick, setTick] = useState(0);
  const lib = useLibrary();
  const libRefresh = useRef(lib.refresh);
  libRefresh.current = lib.refresh;

  const refresh = useCallback(async () => {
    if (!user) return;
    try {
      const r = await get<{ jobs: Job[] }>('/api/jobs');
      for (const j of r.jobs) {
        const before = prev.current.get(j.id);
        if (before && before !== j.status) {
          if (j.status === 'completed') { toast(t('jobs.doneToast', { name: j.output_name || '' }), 'success'); listeners.current.forEach((fn) => fn(j)); if (j.saved_file_id) libRefresh.current(); }
          if (j.status === 'failed') toast(t('jobs.failedToast', { name: j.output_name || '' }), 'error');
        }
        prev.current.set(j.id, j.status);
      }
      setJobs(r.jobs);
    } catch { /* ignore */ }
  }, [user, toast, t]);

  const hasActive = jobs.some((j) => j.status === 'queued' || j.status === 'processing');
  useEffect(() => { if (user) refresh(); else setJobs([]); }, [user, refresh]);
  useEffect(() => {
    if (!user || (!hasActive && tick === 0)) return;
    const iv = setInterval(refresh, 1200);
    const stop = !hasActive ? setTimeout(() => setTick(0), 5000) : undefined;
    return () => { clearInterval(iv); if (stop) clearTimeout(stop); };
  }, [user, hasActive, tick, refresh]);

  const track = useCallback(() => { setTick((x) => x + 1); refresh(); }, [refresh]);
  const cancel = async (id: string) => { await post(`/api/jobs/${id}/cancel`); await refresh(); };
  const retry = async (id: string) => { await post(`/api/jobs/${id}/retry`); track(); };
  const remove = async (id: string) => { await del(`/api/jobs/${id}`); await refresh(); };
  const clear = async () => { await post('/api/jobs/clear'); await refresh(); };
  const onComplete = useCallback((fn: (j: Job) => void) => { listeners.current.add(fn); return () => { listeners.current.delete(fn); }; }, []);

  return <C.Provider value={{ jobs, refresh, cancel, retry, remove, clear, track, onComplete }}>{children}</C.Provider>;
}
export const useJobs = () => useContext(C);
