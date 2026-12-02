import { useState } from 'react';
import { Play } from 'lucide-react';
import { CATEGORY_META, extOf, formatDuration } from '../lib/format';
import type { FileItem } from '../lib/types';

/** Thumbnail with graceful fallback to a category icon. `base` lets public pages use their own URLs. */
export function FileThumb({ file, big, src }: { file: Pick<FileItem, 'id' | 'name' | 'category' | 'has_thumb' | 'duration_seconds' | 'updated_at'> & Partial<FileItem>; big?: boolean; src?: string | null }) {
  const [failed, setFailed] = useState(false);
  const meta = CATEGORY_META[file.category];
  const Icon = meta.icon;
  const url = src !== undefined ? src : file.has_thumb ? `/api/files/${file.id}/thumb` : null;
  if (url && !failed) {
    return (
      <div className="relative size-full">
        <img src={url} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} className="size-full object-cover" />
        {file.category === 'video' && (
          <>
            <span className="absolute inset-0 flex items-center justify-center"><span className="size-10 rounded-full bg-black/50 backdrop-blur flex items-center justify-center"><Play className="size-5 text-white fill-white ms-0.5" /></span></span>
            {file.duration_seconds ? <span className="absolute bottom-1.5 end-1.5 text-[10px] font-semibold bg-black/70 text-white rounded px-1.5 py-0.5" dir="ltr">{formatDuration(file.duration_seconds)}</span> : null}
          </>
        )}
        {file.category === 'gif' && <span className="absolute top-1.5 start-1.5 text-[10px] font-bold bg-black/70 text-white rounded px-1.5 py-0.5">GIF</span>}
      </div>
    );
  }
  return (
    <div className="size-full flex flex-col items-center justify-center gap-1.5" style={{ background: `linear-gradient(135deg, ${meta.color}22, ${meta.color}08)` }}>
      <Icon className={big ? 'size-14' : 'size-9'} style={{ color: meta.color }} strokeWidth={1.5} />
      {extOf(file.name) && <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: meta.color }}>{extOf(file.name)}</span>}
    </div>
  );
}
