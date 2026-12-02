import { Image, Film, Music, FileImage, FileText, FileArchive, FolderKanban, File as FileIcon, FileType2, type LucideIcon } from 'lucide-react';
import type { Category } from './types';

export function formatBytes(n: number | null | undefined, digits = 1): string {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n < 1024) return `${n} B`;
  const u = ['KB', 'MB', 'GB', 'TB'];
  let i = -1; let v = n;
  do { v /= 1024; i++; } while (v >= 1024 && i < u.length - 1);
  return `${v.toFixed(v >= 100 ? 0 : digits)} ${u[i]}`;
}

export function formatDuration(s: number | null | undefined) {
  if (s == null || !Number.isFinite(s)) return '';
  const t = Math.round(s);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

export function formatDate(d: string | Date, lang: string, withTime = false) {
  const date = typeof d === 'string' ? new Date(d) : d;
  return date.toLocaleString(lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-US', withTime
    ? { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { year: 'numeric', month: 'short', day: 'numeric' });
}

export function timeAgo(d: string, lang: string) {
  const diff = (Date.now() - new Date(d).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(lang === 'ar' ? 'ar' : 'en', { numeric: 'auto' });
  if (diff < 60) return rtf.format(-Math.round(diff), 'second');
  if (diff < 3600) return rtf.format(-Math.round(diff / 60), 'minute');
  if (diff < 86400) return rtf.format(-Math.round(diff / 3600), 'hour');
  if (diff < 86400 * 30) return rtf.format(-Math.round(diff / 86400), 'day');
  return formatDate(d, lang);
}

export const CATEGORY_META: Record<Category, { icon: LucideIcon; color: string }> = {
  image: { icon: Image, color: '#3b82f6' },
  video: { icon: Film, color: '#8b5cf6' },
  audio: { icon: Music, color: '#ec4899' },
  gif: { icon: FileImage, color: '#f59e0b' },
  pdf: { icon: FileType2, color: '#ef4444' },
  archive: { icon: FileArchive, color: '#14b8a6' },
  document: { icon: FileText, color: '#22c55e' },
  project: { icon: FolderKanban, color: '#f97316' },
  other: { icon: FileIcon, color: '#64748b' },
};

export const CATEGORIES: Category[] = ['image', 'video', 'audio', 'gif', 'pdf', 'document', 'archive', 'project', 'other'];

export const extOf = (n: string) => (n.includes('.') ? n.split('.').pop()!.toLowerCase() : '');

export const isPlayableAudio = (c: Category) => c === 'audio';

export function copyText(text: string) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
  document.execCommand('copy'); ta.remove();
  return Promise.resolve();
}
