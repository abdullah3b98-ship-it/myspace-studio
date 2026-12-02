import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { get, post, patch } from '../lib/api';
import type { StorageInfo, User } from '../lib/types';
import { usePrefs } from '../lib/i18n';

interface AuthCtx {
  user: User | null; storage: StorageInfo | null; loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (d: { email: string; password: string; username: string; displayName: string }) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (u: User | null) => void;
  updateProfile: (d: Record<string, unknown>) => Promise<User>;
}
const Ctx = createContext<AuthCtx>(null as any);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const { setLang, setTheme, lang } = usePrefs();

  const applyPrefs = useCallback((u: User) => { setLang(u.language); setTheme(u.theme); }, [setLang, setTheme]);

  const refresh = useCallback(async () => {
    try {
      const r = await get<{ user: User; storage: StorageInfo }>('/api/me');
      setUser(r.user); setStorage(r.storage);
    } catch { setUser(null); setStorage(null); }
  }, []);

  useEffect(() => {
    get<{ user: User; storage: StorageInfo }>('/api/me')
      .then((r) => { setUser(r.user); setStorage(r.storage); applyPrefs(r.user); })
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
    const onUnauth = () => { setUser(null); setStorage(null); };
    window.addEventListener('ms:unauthorized', onUnauth);
    return () => window.removeEventListener('ms:unauthorized', onUnauth);
  }, [applyPrefs]);

  const login = async (email: string, password: string) => {
    const r = await post<{ user: User }>('/api/auth/login', { email, password });
    setUser(r.user); applyPrefs(r.user); await refresh();
  };
  const signup = async (d: { email: string; password: string; username: string; displayName: string }) => {
    const r = await post<{ user: User }>('/api/auth/signup', { ...d, language: lang });
    setUser(r.user); await refresh();
  };
  const logout = async () => { await post('/api/auth/logout').catch(() => {}); setUser(null); setStorage(null); };
  const updateProfile = async (d: Record<string, unknown>) => {
    const r = await patch<{ user: User }>('/api/me', d);
    setUser(r.user);
    return r.user;
  };

  return <Ctx.Provider value={{ user, storage, loading, login, signup, logout, refresh, setUser, updateProfile }}>{children}</Ctx.Provider>;
}
export const useAuth = () => useContext(Ctx);
