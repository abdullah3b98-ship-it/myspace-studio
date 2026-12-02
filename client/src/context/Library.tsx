import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { get } from '../lib/api';
import type { Album, FileItem, Folder, Playlist, ShareLink, StorageInfo, Tag } from '../lib/types';
import { useAuth } from './Auth';

interface LibraryCtx {
  files: FileItem[]; folders: Folder[]; tags: Tag[]; albums: Album[]; playlists: Playlist[]; shares: ShareLink[]; storage: StorageInfo | null;
  loaded: boolean; error: string | null;
  refresh: () => Promise<void>;
  fileById: Map<string, FileItem>; folderById: Map<string, Folder>; tagById: Map<string, Tag>;
  patchFile: (id: string, p: Partial<FileItem>) => void;
}
const Ctx = createContext<LibraryCtx>(null as any);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const { user, refresh: refreshMe } = useAuth();
  const [data, setData] = useState({ files: [] as FileItem[], folders: [] as Folder[], tags: [] as Tag[], albums: [] as Album[], playlists: [] as Playlist[], shares: [] as ShareLink[], storage: null as StorageInfo | null });
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await get('/api/library');
      setData(r); setError(null); setLoaded(true);
    } catch (e: any) { setError(e.message); setLoaded(true); }
    refreshMe();
  }, [refreshMe]);

  useEffect(() => {
    if (user) refresh();
    else { setLoaded(false); setData({ files: [], folders: [], tags: [], albums: [], playlists: [], shares: [], storage: null }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const patchFile = useCallback((id: string, p: Partial<FileItem>) => {
    setData((d) => ({ ...d, files: d.files.map((f) => (f.id === id ? { ...f, ...p } : f)) }));
  }, []);

  const value = useMemo<LibraryCtx>(() => ({
    ...data, loaded, error, refresh, patchFile,
    fileById: new Map(data.files.map((f) => [f.id, f])),
    folderById: new Map(data.folders.map((f) => [f.id, f])),
    tagById: new Map(data.tags.map((t) => [t.id, t])),
  }), [data, loaded, error, refresh, patchFile]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useLibrary = () => useContext(Ctx);
