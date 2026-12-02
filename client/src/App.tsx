import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { PrefsProvider } from './lib/i18n';
import { ToastProvider } from './context/Toast';
import { AuthProvider, useAuth } from './context/Auth';
import { LibraryProvider } from './context/Library';
import { UploadsProvider } from './context/Uploads';
import { DownloadsProvider } from './context/Downloads';
import { JobsProvider } from './context/Jobs';
import { PlayerProvider } from './context/Player';
import { ActionsProvider } from './context/Actions';
import { DialogProvider } from './components/Dialogs';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';
import { Landing } from './pages/Landing';
import { Login, Signup, ForgotPassword, ResetPassword } from './pages/Auth';
import { Dashboard } from './pages/Dashboard';
import { FilesPage } from './pages/Files';
import { CategoryPage, AlbumPage } from './pages/Media';
import { FavoritesPage, SharedPage, TrashPage } from './pages/Lists';
import { DownloadsPage } from './pages/Downloads';
import { SettingsPage } from './pages/Settings';
import { PublicProfile, PublicShare, PublicAlbum } from './pages/Public';
import { NotFound } from './pages/NotFound';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="h-full flex items-center justify-center"><Spinner className="size-8" /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  return <>{children}</>;
}

export default function App() {
  return (
    <BrowserRouter>
      <PrefsProvider>
        <ToastProvider>
          <AuthProvider>
            <LibraryProvider>
              <DownloadsProvider>
                <JobsProvider>
                  <UploadsProvider>
                    <PlayerProvider>
                      <DialogProvider>
                        <ActionsProvider>
                          <Routes>
                            <Route path="/" element={<Landing />} />
                            <Route path="/login" element={<Login />} />
                            <Route path="/signup" element={<Signup />} />
                            <Route path="/forgot-password" element={<ForgotPassword />} />
                            <Route path="/reset-password" element={<ResetPassword />} />
                            <Route path="/u/:username" element={<PublicProfile />} />
                            <Route path="/s/:token" element={<PublicShare />} />
                            <Route path="/a/:token" element={<PublicAlbum />} />
                            <Route element={<RequireAuth><Layout /></RequireAuth>}>
                              <Route path="/dashboard" element={<Dashboard />} />
                              <Route path="/files" element={<FilesPage />} />
                              <Route path="/photos" element={<CategoryPage key="photos" kind="photos" />} />
                              <Route path="/photos/albums/:id" element={<AlbumPage />} />
                              <Route path="/videos" element={<CategoryPage key="videos" kind="videos" />} />
                              <Route path="/audio" element={<CategoryPage key="audio" kind="audio" />} />
                              <Route path="/gifs" element={<CategoryPage key="gifs" kind="gifs" />} />
                              <Route path="/documents" element={<CategoryPage key="documents" kind="documents" />} />
                              <Route path="/favorites" element={<FavoritesPage />} />
                              <Route path="/shared" element={<SharedPage />} />
                              <Route path="/downloads" element={<DownloadsPage />} />
                              <Route path="/trash" element={<TrashPage />} />
                              <Route path="/settings" element={<SettingsPage />} />
                            </Route>
                            <Route path="*" element={<NotFound />} />
                          </Routes>
                        </ActionsProvider>
                      </DialogProvider>
                    </PlayerProvider>
                  </UploadsProvider>
                </JobsProvider>
              </DownloadsProvider>
            </LibraryProvider>
          </AuthProvider>
        </ToastProvider>
      </PrefsProvider>
    </BrowserRouter>
  );
}
