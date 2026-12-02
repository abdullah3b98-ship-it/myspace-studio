import { useState } from 'react';
import { Copy, Link2, Trash2, Eye, Download, Globe, Lock, Plus } from 'lucide-react';
import { Button, Modal, Select, Toggle, Badge, IconButton } from './ui';
import { useLibrary } from '../context/Library';
import { useToast } from '../context/Toast';
import { usePrefs } from '../lib/i18n';
import { post, patch, del } from '../lib/api';
import { copyText, formatDate } from '../lib/format';
import type { FileItem } from '../lib/types';
import { useAuth } from '../context/Auth';

export function ShareModal({ file, onClose }: { file: FileItem; onClose: () => void }) {
  const { shares, refresh, patchFile } = useLibrary();
  const { user } = useAuth();
  const { t, lang } = usePrefs();
  const toast = useToast();
  const [allowDownload, setAllowDownload] = useState(true);
  const [expires, setExpires] = useState('0');
  const [busy, setBusy] = useState(false);
  const links = shares.filter((s) => s.file_id === file.id);
  const urlOf = (token: string) => `${location.origin}/s/${token}`;

  const create = async () => {
    setBusy(true);
    try {
      const r = await post('/api/shares', { fileId: file.id, allowDownload, expiresInDays: Number(expires) || undefined });
      await refresh();
      await copyText(urlOf(r.share.token)).catch(() => {});
      toast(t('share.createdCopied'));
    } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const setPublic = async (v: boolean) => {
    try { await patch(`/api/files/${file.id}`, { isPublic: v }); patchFile(file.id, { is_public: v }); toast(v ? t('share.nowPublic') : t('share.nowPrivate')); }
    catch (e: any) { toast(e.message, 'error'); }
  };
  const act = async (fn: () => Promise<unknown>, msg?: string) => { try { await fn(); await refresh(); if (msg) toast(msg); } catch (e: any) { toast(e.message, 'error'); } };

  return (
    <Modal open onClose={onClose} title={<span className="flex items-center gap-2"><Link2 className="size-5 text-brand" />{t('share.title')} — <span className="text-muted font-normal truncate">{file.name}</span></span>} size="lg">
      <div className="space-y-5">
        <div className="rounded-xl border border-line p-4">
          <Toggle checked={file.is_public} onChange={setPublic}
            label={file.is_public ? t('share.publicFile') : t('share.privateFile')}
            desc={file.is_public ? t('share.publicDesc', { user: user?.username ?? '' }) : t('share.privateDesc')} />
          {file.is_public && <p className="mt-3 text-xs text-faint flex items-center gap-1.5"><Globe className="size-3.5" />{location.origin}/u/{user?.username}</p>}
        </div>

        <div className="rounded-xl border border-line p-4 space-y-3">
          <h3 className="font-semibold text-sm">{t('share.newLink')}</h3>
          <div className="grid sm:grid-cols-2 gap-3 items-end">
            <Select label={t('share.expiry')} value={expires} onChange={(e) => setExpires(e.target.value)} className="w-full">
              <option value="0">{t('share.never')}</option><option value="1">{t('share.days', { n: 1 })}</option>
              <option value="7">{t('share.days', { n: 7 })}</option><option value="30">{t('share.days', { n: 30 })}</option>
            </Select>
            <div className="h-10 flex items-center"><Toggle checked={allowDownload} onChange={setAllowDownload} label={t('share.allowDownload')} /></div>
          </div>
          <Button variant="primary" icon={<Plus className="size-4" />} loading={busy} onClick={create}>{t('share.create')}</Button>
        </div>

        <div>
          <h3 className="font-semibold text-sm mb-2">{t('share.links')} ({links.length})</h3>
          {links.length === 0 && <p className="text-sm text-faint">{t('share.noLinks')}</p>}
          <div className="space-y-2">
            {links.map((s) => {
              const expired = s.expires_at && new Date(s.expires_at) < new Date();
              return (
                <div key={s.id} className="rounded-xl bg-elevated/60 border border-line p-3">
                  <div className="flex items-center gap-2">
                    <code className={`flex-1 text-xs truncate ${s.is_active && !expired ? '' : 'line-through text-faint'}`} dir="ltr">{urlOf(s.token)}</code>
                    <IconButton label={t('common.copy')} onClick={() => copyText(urlOf(s.token)).then(() => toast(t('common.copied')))}><Copy className="size-4" /></IconButton>
                    <IconButton label={t('common.delete')} onClick={() => act(() => del(`/api/shares/${s.id}`), t('share.deleted'))}><Trash2 className="size-4 text-red-400" /></IconButton>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-2 text-xs text-muted">
                    <span className="inline-flex items-center gap-1"><Eye className="size-3.5" />{s.view_count}</span>
                    <span className="inline-flex items-center gap-1"><Download className="size-3.5" />{s.download_count}</span>
                    {s.expires_at && <span>{expired ? t('share.expired') : t('share.expiresOn', { d: formatDate(s.expires_at, lang) })}</span>}
                    {!s.allow_download && <Badge color="#f59e0b">{t('share.viewOnly')}</Badge>}
                    <span className="ms-auto inline-flex items-center gap-2">
                      {s.is_active ? <Badge color="#22c55e">{t('share.active')}</Badge> : <Badge color="#ef4444"><Lock className="size-3" />{t('share.revoked')}</Badge>}
                      <Button size="sm" variant="outline" onClick={() => act(() => patch(`/api/shares/${s.id}`, { isActive: !s.is_active }), s.is_active ? t('share.revokedToast') : t('share.enabledToast'))}>
                        {s.is_active ? t('share.revoke') : t('share.enable')}
                      </Button>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
}
