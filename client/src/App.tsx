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
import { lazy, Suspense } from 'react';
import { IdeasPage } from './pages/Ideas';
import { StudioHome } from './studio/StudioHome';

// Studio editors are code-split: they're heavy and not needed for the file manager.
const ImageStudio = lazy(() => import('./studio/ImageStudio').then((m) => ({ default: m.ImageStudio })));
const VideoStudio = lazy(() => import('./studio/VideoStudio').then((m) => ({ default: m.VideoStudio })));
const DocsPage = lazy(() => import('./studio/Docs').then((m) => ({ default: m.DocsPage })));
const DocEditor = lazy(() => import('./studio/Docs').then((m) => ({ default: m.DocEditor })));
const SlidesPage = lazy(() => import('./studio/Slides').then((m) => ({ default: m.SlidesPage })));
const SlidesEditor = lazy(() => import('./studio/Slides').then((m) => ({ default: m.SlidesEditor })));
const Lazy = ({ children }: { children: ReactNode }) => <Suspense fallback={<div className="py-20 flex justify-center"><Spinner className="size-8" /></div>}>{children}</Suspense>;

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
                              <Route path="/ideas" element={<IdeasPage />} />
                              <Route path="/studio" element={<StudioHome />} />
                              <Route path="/studio/image" element={<Lazy><ImageStudio /></Lazy>} />
                              <Route path="/studio/video" element={<Lazy><VideoStudio /></Lazy>} />
                              <Route path="/studio/docs" element={<Lazy><DocsPage /></Lazy>} />
                              <Route path="/studio/docs/:id" element={<Lazy><DocEditor /></Lazy>} />
                              <Route path="/studio/slides" element={<Lazy><SlidesPage /></Lazy>} />
                              <Route path="/studio/slides/:id" element={<Lazy><SlidesEditor /></Lazy>} />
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
