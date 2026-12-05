import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DICT as DICT1 } from './dict';
import { DICT2 } from './dict2';

const DICT = { ...DICT1, ...DICT2 };

export type Lang = 'ar' | 'en';
export type Theme = 'dark' | 'light';
type Key = keyof typeof DICT;

interface Prefs {
  lang: Lang; theme: Theme; dir: 'rtl' | 'ltr';
  setLang: (l: Lang) => void; setTheme: (t: Theme) => void;
  t: (k: Key | string, vars?: Record<string, string | number>) => string;
}

const Ctx = createContext<Prefs>(null as any);

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem('ms_lang') as Lang) || 'ar');
  const [theme, setThemeState] = useState<Theme>(() => (localStorage.getItem('ms_theme') as Theme) || 'dark');

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem('ms_lang', lang);
  }, [lang]);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'dark' ? '#0b0d12' : '#f5f6fa');
    localStorage.setItem('ms_theme', theme);
  }, [theme]);

  const t = useCallback((k: string, vars?: Record<string, string | number>) => {
    const e = (DICT as unknown as Record<string, readonly [string, string]>)[k];
    let s = e ? e[lang === 'ar' ? 0 : 1] : k;
    if (vars) for (const [vk, vv] of Object.entries(vars)) s = s.replaceAll(`{${vk}}`, String(vv));
    return s;
  }, [lang]);

  const value = useMemo<Prefs>(() => ({ lang, theme, dir: lang === 'ar' ? 'rtl' : 'ltr', setLang: setLangState, setTheme: setThemeState, t }), [lang, theme, t]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const usePrefs = () => useContext(Ctx);
export const useT = () => useContext(Ctx).t;
