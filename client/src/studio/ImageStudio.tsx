import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Palette, ImagePlus, FilePlus2, Type, Square, Circle, Minus, Image as ImageIcon, Crop, RotateCw, RotateCcw, FlipHorizontal2, FlipVertical2, Undo2, Redo2, Trash2,
  Download, FolderPlus, BringToFront, SendToBack, SlidersHorizontal, Layers, X, Check, Bold, AlignLeft, AlignCenter, AlignRight, Star,
} from 'lucide-react';
import { PageHeader } from '../components/Layout';
import { Button, IconButton, Input, Select, Segmented, Textarea, Toggle, cx } from '../components/ui';
import { usePrefs } from '../lib/i18n';
import { useToast } from '../context/Toast';
import { useLibrary } from '../context/Library';
import { MediaPicker, downloadBlob, fileSrc, imagesForm, runExport, uid } from './shared';
import type { FileItem } from '../lib/types';

type Filters = { brightness: number; contrast: number; saturate: number; grayscale: number; sepia: number; blur: number; hue: number };
const F0: Filters = { brightness: 100, contrast: 100, saturate: 100, grayscale: 0, sepia: 0, blur: 0, hue: 0 };
interface Base { fileId: string; name: string; sw: number; sh: number; crop: { x: number; y: number; w: number; h: number }; rotate: 0 | 90 | 180 | 270; flipH: boolean; flipV: boolean; filters: Filters }
interface Layer {
  id: string; type: 'text' | 'image' | 'rect' | 'ellipse' | 'line' | 'star'; x: number; y: number; w: number; h: number; rotation: number; opacity: number;
  text?: string; fontSize?: number; color?: string; bold?: boolean; align?: 'left' | 'center' | 'right'; outline?: string | null; shadow?: boolean;
  fill?: string; stroke?: string | null; strokeWidth?: number; radius?: number; fileId?: string;
}
interface Design { w: number; h: number; background: string | null; base: Base | null; layers: Layer[] }

const PRESETS: [string, number, number][] = [['post', 1080, 1080], ['story', 1080, 1920], ['hd', 1920, 1080], ['thumb', 1280, 720], ['a4', 2480, 3508], ['cover', 1500, 500]];
const imgCache = new Map<string, Promise<HTMLImageElement>>();
const loadImg = (id: string) => {
  if (!imgCache.has(id)) imgCache.set(id, new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => { imgCache.delete(id); rej(new Error('image')); }; im.src = fileSrc(id); }));
  return imgCache.get(id)!;
};
const filterCss = (f: Filters) => `brightness(${f.brightness}%) contrast(${f.contrast}%) saturate(${f.saturate}%) grayscale(${f.grayscale}%) sepia(${f.sepia}%) hue-rotate(${f.hue}deg) blur(${f.blur}px)`;
const hasArabic = (s: string) => /[\u0600-\u06FF]/.test(s);

/** Single renderer used for the live preview and the final export. */
async function draw(ctx: CanvasRenderingContext2D, d: Design, scale: number, skipCrop = false) {
  const W = d.w * scale, H = d.h * scale;
  ctx.save(); ctx.clearRect(0, 0, W, H);
  if (d.background) { ctx.fillStyle = d.background; ctx.fillRect(0, 0, W, H); }
  if (d.base) {
    const b = d.base; const im = await loadImg(b.fileId).catch(() => null);
    if (im) {
      const c = skipCrop ? { x: 0, y: 0, w: b.sw, h: b.sh } : b.crop;
      ctx.save();
      ctx.filter = filterCss(b.filters);
      ctx.translate(W / 2, H / 2); ctx.rotate((b.rotate * Math.PI) / 180); ctx.scale(b.flipH ? -1 : 1, b.flipV ? -1 : 1);
      const rot = b.rotate % 180 !== 0; const dw = rot ? H : W; const dh = rot ? W : H;
      ctx.drawImage(im, c.x, c.y, c.w, c.h, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();
    }
  }
  for (const l of d.layers) {
    ctx.save();
    ctx.globalAlpha = l.opacity;
    const x = l.x * scale, y = l.y * scale, w = l.w * scale, h = l.h * scale;
    ctx.translate(x + w / 2, y + h / 2); ctx.rotate((l.rotation * Math.PI) / 180); ctx.translate(-w / 2, -h / 2);
    if (l.type === 'image' && l.fileId) {
      const im = await loadImg(l.fileId).catch(() => null);
      if (im) { const r = Math.min(w / im.width, h / im.height); const iw = im.width * r, ih = im.height * r; ctx.drawImage(im, (w - iw) / 2, (h - ih) / 2, iw, ih); }
    } else if (l.type === 'text') {
      const fs = (l.fontSize || 64) * scale;
      ctx.font = `${l.bold ? 700 : 400} ${fs}px Cairo, Inter, Arial, sans-serif`;
      ctx.textBaseline = 'top';
      const rtl = hasArabic(l.text || '');
      ctx.direction = rtl ? 'rtl' : 'ltr';
      const al = l.align || 'center';
      ctx.textAlign = al === 'center' ? 'center' : al === 'left' ? 'left' : 'right';
      const ax = al === 'center' ? w / 2 : al === 'left' ? 0 : w;
      const lines: string[] = [];
      for (const para of (l.text || '').split('\n')) {
        let line = '';
        for (const word of para.split(' ')) { const tryL = line ? `${line} ${word}` : word; if (ctx.measureText(tryL).width > w && line) { lines.push(line); line = word; } else line = tryL; }
        lines.push(line);
      }
      if (l.shadow) { ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = fs * 0.25; ctx.shadowOffsetY = fs * 0.06; }
      lines.forEach((ln, i) => {
        const ly = i * fs * 1.3;
        if (l.outline) { ctx.lineWidth = Math.max(2, fs * 0.08); ctx.strokeStyle = l.outline; ctx.lineJoin = 'round'; ctx.strokeText(ln, ax, ly); }
        ctx.fillStyle = l.color || '#fff'; ctx.fillText(ln, ax, ly);
      });
    } else {
      ctx.beginPath();
      if (l.type === 'ellipse') ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      else if (l.type === 'line') { ctx.rect(0, h / 2 - Math.max(1, h / 2), w, Math.max(2, h)); }
      else if (l.type === 'star') { for (let k = 0; k < 10; k++) { const r = k % 2 ? 0.4 : 1; const a = -Math.PI / 2 + (k * Math.PI) / 5; const px = w / 2 + (Math.cos(a) * r * w) / 2, py = h / 2 + (Math.sin(a) * r * h) / 2; if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py); } ctx.closePath(); }
      else { const r = Math.min(w, h) * ((l.radius ?? 0) / 100); ctx.roundRect(0, 0, w, h, r); }
      if (l.fill) { ctx.fillStyle = l.fill; ctx.fill(); }
      if (l.stroke && l.strokeWidth) { ctx.lineWidth = l.strokeWidth * scale; ctx.strokeStyle = l.stroke; ctx.stroke(); }
    }
    ctx.restore();
  }
  ctx.restore();
}

export function ImageStudio() {
  const { t } = usePrefs();
  const toast = useToast();
  const { refresh } = useLibrary();
  const [d, setD] = useState<Design | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [picker, setPicker] = useState<null | 'base' | 'layer'>(null);
  const [tab, setTab] = useState<'adjust' | 'layers' | 'export'>('layers');
  const [crop, setCrop] = useState<Base['crop'] | null>(null);
  const [name, setName] = useState('design');
  const past = useRef<string[]>([]); const future = useRef<string[]>([]);

  const set = useCallback((fn: (d: Design) => Design, record = true) => setD((x) => { if (!x) return x; if (record) { past.current.push(JSON.stringify(x)); if (past.current.length > 60) past.current.shift(); future.current = []; } return fn(x); }), []);
  const undo = () => { const p = past.current.pop(); if (p && d) { future.current.push(JSON.stringify(d)); setD(JSON.parse(p)); } };
  const redo = () => { const n = future.current.pop(); if (n && d) { past.current.push(JSON.stringify(d)); setD(JSON.parse(n)); } };

  const newBlank = (w: number, h: number) => { past.current = []; future.current = []; setD({ w, h, background: '#ffffff', base: null, layers: [] }); setName('design'); setTab('layers'); setSel(null); };
  const openImage = async (f: FileItem) => {
    try {
      const im = await loadImg(f.id);
      past.current = []; future.current = [];
      setD({ w: im.width, h: im.height, background: null, base: { fileId: f.id, name: f.name, sw: im.width, sh: im.height, crop: { x: 0, y: 0, w: im.width, h: im.height }, rotate: 0, flipH: false, flipV: false, filters: { ...F0 } }, layers: [] });
      setName(`${f.name.replace(/\.[^.]+$/, '')}-edited`); setTab('adjust'); setSel(null);
    } catch { toast(t('img.loadFailed'), 'error'); }
  };
  const addLayer = (l: Omit<Layer, 'id' | 'rotation' | 'opacity'> & Partial<Layer>) => { const nl: Layer = { id: uid(), rotation: 0, opacity: 1, ...l }; set((x) => ({ ...x, layers: [...x.layers, nl] })); setSel(nl.id); setTab('layers'); };
  const upd = (id: string, p: Partial<Layer>, rec = false) => set((x) => ({ ...x, layers: x.layers.map((l) => (l.id === id ? { ...l, ...p } : l)) }), rec);
  const base = d?.base;
  const updBase = (p: Partial<Base>, rec = true) => set((x) => (x.base ? { ...x, base: { ...x.base, ...p } } : x), rec);
  const rotateBase = (deg: 90 | -90) => set((x) => {
    if (!x.base) return x; const r = (((x.base.rotate + deg) % 360) + 360) % 360 as Base['rotate'];
    const sx = x.w / (x.base.rotate % 180 ? x.base.crop.h : x.base.crop.w);
    const cw = r % 180 ? x.base.crop.h : x.base.crop.w; const ch = r % 180 ? x.base.crop.w : x.base.crop.h;
    return { ...x, w: Math.round(cw * sx), h: Math.round(ch * sx), base: { ...x.base, rotate: r } };
  });
  const applyCrop = () => {
    if (!crop || !base) return;
    set((x) => { const c = { x: Math.round(crop.x), y: Math.round(crop.y), w: Math.max(1, Math.round(crop.w)), h: Math.max(1, Math.round(crop.h)) }; const rot = x.base!.rotate % 180 !== 0; return { ...x, w: rot ? c.h : c.w, h: rot ? c.w : c.h, base: { ...x.base!, crop: c } }; });
    setCrop(null);
  };

  if (!d) {
    return (
      <div>
        <PageHeader title={t('nav.imageStudio')} desc={t('img.desc')} icon={<Palette className="size-5" />} />
        <div className="grid md:grid-cols-2 gap-4">
          <button onClick={() => setPicker('base')} className="rounded-2xl border border-line bg-card p-6 text-start hover:border-brand/50 transition" data-testid="img-open">
            <ImagePlus className="size-8 text-pink-400 mb-3" /><h3 className="font-bold text-lg">{t('img.editPhoto')}</h3><p className="text-sm text-muted">{t('img.editPhotoDesc')}</p>
          </button>
          <div className="rounded-2xl border border-line bg-card p-6">
            <FilePlus2 className="size-8 text-violet-400 mb-3" /><h3 className="font-bold text-lg">{t('img.newDesign')}</h3><p className="text-sm text-muted mb-4">{t('img.newDesignDesc')}</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {PRESETS.map(([k, w, h]) => <Button key={k} size="sm" variant="outline" onClick={() => newBlank(w, h)} data-testid={`preset-${k}`}><span className="truncate">{t(`img.preset.${k}`)}</span><span className="text-faint text-[10px]" dir="ltr">{w}×{h}</span></Button>)}
            </div>
          </div>
        </div>
        <MediaPicker open={picker === 'base'} onClose={() => setPicker(null)} categories={['image', 'gif']} onPick={(fs) => openImage(fs[0])} />
      </div>
    );
  }

  const selL = d.layers.find((l) => l.id === sel) ?? null;
  return (
    <div className="-mx-3 sm:-mx-6 -my-5 sm:-my-7 flex flex-col min-h-[calc(100vh-4rem)]">
      <div className="sticky top-16 z-20 bg-panel/95 backdrop-blur border-b border-line flex flex-wrap items-center gap-1 px-3 sm:px-5 py-2">
        <IconButton label={t('common.close')} onClick={() => setD(null)}><X className="size-5" /></IconButton>
        <input value={name} onChange={(e) => setName(e.target.value)} className="w-40 sm:w-56 bg-transparent font-bold outline-none rounded-lg px-2 h-9 hover:bg-elevated focus:bg-elevated" dir="auto" aria-label={t('common.name')} />
        <span className="text-xs text-faint" dir="ltr">{d.w}×{d.h}</span>
        <span className="mx-1 h-6 border-s border-line" />
        <IconButton label={t('docs.undo')} onClick={undo} disabled={!past.current.length}><Undo2 className="size-4" /></IconButton>
        <IconButton label={t('docs.redo')} onClick={redo} disabled={!future.current.length}><Redo2 className="size-4" /></IconButton>
        <span className="mx-1 h-6 border-s border-line" />
        <Button size="sm" variant="ghost" icon={<Type className="size-4" />} onClick={() => addLayer({ type: 'text', x: d.w * 0.1, y: d.h * 0.4, w: d.w * 0.8, h: d.h * 0.15, text: t('img.yourText'), fontSize: Math.round(Math.min(d.w, d.h) / 12), color: '#ffffff', bold: true, align: 'center', outline: '#000000', shadow: true })} data-testid="img-add-text">{t('slides.text')}</Button>
        <Button size="sm" variant="ghost" icon={<Square className="size-4" />} onClick={() => addLayer({ type: 'rect', x: d.w * 0.3, y: d.h * 0.3, w: d.w * 0.4, h: d.h * 0.25, fill: '#6366f1', radius: 12 })}>{t('shape.rect')}</Button>
        <IconButton label={t('shape.ellipse')} onClick={() => addLayer({ type: 'ellipse', x: d.w * 0.35, y: d.h * 0.35, w: Math.min(d.w, d.h) * 0.3, h: Math.min(d.w, d.h) * 0.3, fill: '#ec4899' })}><Circle className="size-4" /></IconButton>
        <IconButton label={t('shape.star')} onClick={() => addLayer({ type: 'star', x: d.w * 0.4, y: d.h * 0.4, w: Math.min(d.w, d.h) * 0.2, h: Math.min(d.w, d.h) * 0.2, fill: '#eab308' })}><Star className="size-4" /></IconButton>
        <IconButton label={t('shape.line')} onClick={() => addLayer({ type: 'line', x: d.w * 0.2, y: d.h * 0.5, w: d.w * 0.6, h: Math.max(4, d.h * 0.006), fill: '#ffffff' })}><Minus className="size-4" /></IconButton>
        <Button size="sm" variant="ghost" icon={<ImageIcon className="size-4" />} onClick={() => setPicker('layer')}>{t('docs.image')}</Button>
      </div>

      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        <div className="flex-1 min-w-0 p-3 sm:p-6 bg-elevated/30 flex items-start justify-center" onPointerDown={() => setSel(null)}>
          <Stage d={d} sel={sel} crop={crop} onCrop={setCrop} onSelect={setSel} onChange={upd} />
        </div>
        <aside className="lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-s border-line bg-panel/50 p-4 space-y-4 overflow-y-auto lg:max-h-[calc(100vh-8rem)]">
          <Segmented value={tab} onChange={setTab} options={[
            { value: 'adjust', label: <><SlidersHorizontal className="size-4" />{t('img.adjust')}</> },
            { value: 'layers', label: <><Layers className="size-4" />{t('img.layers')}</> },
            { value: 'export', label: <><Download className="size-4" />{t('studio.export')}</> },
          ]} />
          {tab === 'adjust' && (
            <div className="space-y-4">
              {!base ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <Input label={t('quality.width')} type="number" value={d.w} onChange={(e) => set((x) => ({ ...x, w: Math.max(16, Math.min(8000, +e.target.value || 16)) }), false)} dir="ltr" />
                    <Input label={t('quality.height')} type="number" value={d.h} onChange={(e) => set((x) => ({ ...x, h: Math.max(16, Math.min(8000, +e.target.value || 16)) }), false)} dir="ltr" />
                  </div>
                  <label className="block"><span className="block text-xs font-semibold text-muted mb-1">{t('slides.background')}</span>
                    <div className="flex gap-2"><input type="color" value={d.background || '#ffffff'} onChange={(e) => set((x) => ({ ...x, background: e.target.value }), false)} className="h-9 flex-1 rounded-lg border border-line" aria-label={t('slides.background')} />
                      <Button size="sm" variant={d.background ? 'ghost' : 'outline'} onClick={() => set((x) => ({ ...x, background: x.background ? null : '#ffffff' }))}>{t('img.transparent')}</Button></div>
                  </label>
                  <Button size="sm" variant="outline" icon={<ImagePlus className="size-4" />} onClick={() => setPicker('base')}>{t('img.useBasePhoto')}</Button>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap gap-1">
                    <Button size="sm" variant={crop ? 'primary' : 'outline'} icon={<Crop className="size-4" />} onClick={() => setCrop(crop ? null : { ...base.crop })} data-testid="img-crop">{t('img.crop')}</Button>
                    <IconButton label={t('img.rotateLeft')} onClick={() => rotateBase(-90)}><RotateCcw className="size-4" /></IconButton>
                    <IconButton label={t('img.rotateRight')} onClick={() => rotateBase(90)}><RotateCw className="size-4" /></IconButton>
                    <IconButton label={t('img.flipH')} active={base.flipH} onClick={() => updBase({ flipH: !base.flipH })}><FlipHorizontal2 className="size-4" /></IconButton>
                    <IconButton label={t('img.flipV')} active={base.flipV} onClick={() => updBase({ flipV: !base.flipV })}><FlipVertical2 className="size-4" /></IconButton>
                  </div>
                  {crop && (
                    <div className="rounded-xl border border-brand/40 p-3 space-y-2">
                      <p className="text-xs text-muted">{t('img.cropHint')}</p>
                      <div className="flex flex-wrap gap-1">
                        {([['free', 0], ['1:1', 1], ['4:3', 4 / 3], ['16:9', 16 / 9], ['9:16', 9 / 16], ['3:2', 1.5]] as const).map(([l, r]) => (
                          <button key={l} onClick={() => { if (!r) return; const cw = Math.min(base.sw, base.sh * r); const ch = cw / r; setCrop({ x: (base.sw - cw) / 2, y: (base.sh - ch) / 2, w: cw, h: ch }); }} className="h-7 px-2 rounded-lg border border-line text-xs font-semibold hover:bg-elevated">{l === 'free' ? t('img.free') : l}</button>
                        ))}
                      </div>
                      <p className="text-xs text-faint" dir="ltr">{Math.round(crop.w)}×{Math.round(crop.h)}</p>
                      <div className="flex gap-2"><Button size="sm" variant="primary" icon={<Check className="size-4" />} onClick={applyCrop} data-testid="img-crop-apply">{t('img.applyCrop')}</Button><Button size="sm" variant="ghost" onClick={() => setCrop(null)}>{t('common.cancel')}</Button></div>
                    </div>
                  )}
                  {([['brightness', 0, 200, '%'], ['contrast', 0, 200, '%'], ['saturate', 0, 300, '%'], ['grayscale', 0, 100, '%'], ['sepia', 0, 100, '%'], ['hue', -180, 180, '°'], ['blur', 0, 20, 'px']] as const).map(([k, mn, mx, u]) => (
                    <label key={k} className="block">
                      <span className="flex justify-between text-xs font-semibold text-muted mb-1"><span>{t(`img.f.${k}`)}</span><span dir="ltr">{base.filters[k]}{u}</span></span>
                      <input type="range" min={mn} max={mx} value={base.filters[k]} onChange={(e) => updBase({ filters: { ...base.filters, [k]: +e.target.value } }, false)} className="w-full" data-testid={`filter-${k}`} />
                    </label>
                  ))}
                  <div className="flex flex-wrap gap-1">
                    {([['none', F0], ['bw', { ...F0, grayscale: 100, contrast: 115 }], ['vintage', { ...F0, sepia: 45, contrast: 90, brightness: 105, saturate: 80 }], ['vivid', { ...F0, saturate: 160, contrast: 115 }], ['cool', { ...F0, hue: -15, saturate: 110 }], ['warm', { ...F0, sepia: 20, saturate: 125, hue: 8 }]] as const).map(([k, f]) => (
                      <button key={k} onClick={() => updBase({ filters: { ...f } })} className="h-7 px-2.5 rounded-lg border border-line text-xs font-semibold hover:bg-elevated">{t(`img.preset.f.${k}`)}</button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          {tab === 'layers' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-line divide-y divide-line">
                {d.layers.length === 0 && <p className="text-xs text-faint p-3">{t('img.noLayers')}</p>}
                {[...d.layers].reverse().map((l) => (
                  <button key={l.id} onClick={() => setSel(l.id)} className={cx('w-full flex items-center gap-2 px-3 py-2 text-sm text-start', sel === l.id ? 'bg-brand/10 text-brand' : 'hover:bg-elevated')}>
                    {l.type === 'text' ? <Type className="size-4" /> : l.type === 'image' ? <ImageIcon className="size-4" /> : <Square className="size-4" />}
                    <span className="truncate flex-1" dir="auto">{l.type === 'text' ? l.text : t(`img.layer.${l.type}`)}</span>
                  </button>
                ))}
              </div>
              {selL && <LayerProps l={selL} onChange={(p, rec) => upd(selL.id, p, rec)} onDelete={() => { set((x) => ({ ...x, layers: x.layers.filter((y) => y.id !== selL.id) })); setSel(null); }}
                onOrder={(front) => set((x) => { const rest = x.layers.filter((y) => y.id !== selL.id); return { ...x, layers: front ? [...rest, selL] : [selL, ...rest] }; })} />}
            </div>
          )}
          {tab === 'export' && <ExportPanel d={d} name={name} onSaved={refresh} />}
        </aside>
      </div>
      <MediaPicker open={!!picker} onClose={() => setPicker(null)} categories={['image', 'gif']} onPick={async (fs) => {
        if (picker === 'base') { if (d.base || d.layers.length) { const im = await loadImg(fs[0].id).catch(() => null); if (!im) return; set((x) => ({ ...x, w: im.width, h: im.height, base: { fileId: fs[0].id, name: fs[0].name, sw: im.width, sh: im.height, crop: { x: 0, y: 0, w: im.width, h: im.height }, rotate: 0, flipH: false, flipV: false, filters: { ...F0 } } })); } else openImage(fs[0]); }
        else { const im = await loadImg(fs[0].id).catch(() => null); if (!im) return; const r = Math.min((d.w * 0.5) / im.width, (d.h * 0.5) / im.height); addLayer({ type: 'image', fileId: fs[0].id, x: (d.w - im.width * r) / 2, y: (d.h - im.height * r) / 2, w: im.width * r, h: im.height * r }); }
      }} />
    </div>
  );
}

function Stage({ d, sel, crop, onCrop, onSelect, onChange }: { d: Design; sel: string | null; crop: Base['crop'] | null; onCrop: (c: Base['crop']) => void; onSelect: (id: string | null) => void; onChange: (id: string, p: Partial<Layer>, rec?: boolean) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 600, h: 600 });
  const dragR = useRef<{ id: string; kind: string; sx: number; sy: number; o: any; first: boolean } | null>(null);
  useLayoutEffect(() => { const el = wrap.current!; const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: Math.max(320, window.innerHeight - 220) })); ro.observe(el); return () => ro.disconnect(); }, []);
  // in crop mode we show the whole (uncropped) image
  const cropMode = !!(crop && d.base);
  // crop happens on the un-rotated, un-flipped source so the rectangle maps 1:1 to source pixels
  const viewW = cropMode ? d.base!.sw : d.w;
  const viewH = cropMode ? d.base!.sh : d.h;
  const s = Math.min(box.w / viewW, box.h / viewH, 1);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  useEffect(() => {
    let off = false;
    const c = cv.current!; const ctx = c.getContext('2d')!;
    const k = s * dpr;
    c.width = Math.max(1, Math.round(viewW * k)); c.height = Math.max(1, Math.round(viewH * k));
    const dd: Design = cropMode ? { ...d, w: viewW, h: viewH, layers: [], base: { ...d.base!, rotate: 0, flipH: false, flipV: false } } : d;
    document.fonts?.load('700 40px Cairo').finally(() => { if (!off) draw(ctx, dd, k, cropMode); });
    return () => { off = true; };
  }, [d, s, dpr, cropMode, viewW, viewH]);

  const start = (e: React.PointerEvent, id: string, kind: string, o: any) => { e.stopPropagation(); if (id !== '__crop') onSelect(id); (e.target as HTMLElement).setPointerCapture(e.pointerId); dragR.current = { id, kind, sx: e.clientX, sy: e.clientY, o: { ...o }, first: true }; };
  const move = (e: React.PointerEvent) => {
    const g = dragR.current; if (!g) return;
    const dx = (e.clientX - g.sx) / s, dy = (e.clientY - g.sy) / s; const o = g.o;
    let { x, y, w, h } = o;
    if (g.kind === 'move') { x += dx; y += dy; } else {
      if (g.kind.includes('e')) w = Math.max(10, o.w + dx); if (g.kind.includes('s')) h = Math.max(4, o.h + dy);
      if (g.kind.includes('w')) { w = Math.max(10, o.w - dx); x = o.x + o.w - w; } if (g.kind.includes('n')) { h = Math.max(4, o.h - dy); y = o.y + o.h - h; }
    }
    if (g.id === '__crop') { // crop rect is in source px; display is rotated image space (we only allow crop when rotation is 0/180 for exact mapping)
      const W = d.base!.sw, H = d.base!.sh; x = Math.max(0, Math.min(x, W - 10)); y = Math.max(0, Math.min(y, H - 10)); w = Math.min(w, W - x); h = Math.min(h, H - y);
      onCrop({ x, y, w, h });
    } else { onChange(g.id, { x, y, w, h }, g.first); g.first = false; }
  };
  const handles = (id: string, o: any) => (['nw', 'ne', 'sw', 'se'] as const).map((k) => (
    <span key={k} onPointerDown={(e) => start(e, id, k, o)} className="absolute size-3.5 bg-white border-2 border-brand rounded-sm" style={{ [k.includes('n') ? 'top' : 'bottom']: -7, [k.includes('w') ? 'left' : 'right']: -7, cursor: `${k}-resize` }} />
  ));
  const checker = 'repeating-conic-gradient(#8884 0% 25%, transparent 0% 50%) 50% / 16px 16px';
  return (
    <div ref={wrap} className="w-full flex justify-center">
      <div className="relative shadow-2xl shadow-black/30" style={{ width: viewW * s, height: viewH * s, background: checker }} onPointerMove={move} onPointerUp={() => (dragR.current = null)} data-testid="img-stage">
        <canvas ref={cv} style={{ width: viewW * s, height: viewH * s, display: 'block' }} />
        {!cropMode && d.layers.map((l) => (
          <div key={l.id} onPointerDown={(e) => start(e, l.id, 'move', l)} className={cx('absolute cursor-move', sel === l.id ? 'outline outline-2 outline-brand' : 'hover:outline hover:outline-1 hover:outline-brand/50')}
            style={{ left: l.x * s, top: l.y * s, width: l.w * s, height: l.h * s, transform: l.rotation ? `rotate(${l.rotation}deg)` : undefined }} data-layer={l.type}>
            {sel === l.id && handles(l.id, l)}
          </div>
        ))}
        {cropMode && (
          <div className="absolute inset-0 overflow-hidden">
            <div onPointerDown={(e) => start(e, '__crop', 'move', crop)} className="absolute border-2 border-white cursor-move" style={{ left: crop!.x * s, top: crop!.y * s, width: crop!.w * s, height: crop!.h * s, boxShadow: '0 0 0 9999px rgba(0,0,0,.55)' }} data-testid="crop-rect">
              <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 pointer-events-none">{Array.from({ length: 9 }, (_, i) => <span key={i} className="border border-white/30" />)}</div>
              {handles('__crop', crop)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function LayerProps({ l, onChange, onDelete, onOrder }: { l: Layer; onChange: (p: Partial<Layer>, rec?: boolean) => void; onDelete: () => void; onOrder: (front: boolean) => void }) {
  const { t } = usePrefs();
  const color = (label: string, v: string | null | undefined, k: keyof Layer) => (
    <label className="block"><span className="block text-xs font-semibold text-muted mb-1">{label}</span><input type="color" value={v || '#000000'} onChange={(e) => onChange({ [k]: e.target.value } as any)} className="h-9 w-full rounded-lg border border-line" aria-label={label} /></label>
  );
  return (
    <div className="space-y-3">
      <div className="flex gap-1">
        <IconButton label={t('slides.front')} onClick={() => onOrder(true)}><BringToFront className="size-4" /></IconButton>
        <IconButton label={t('slides.back')} onClick={() => onOrder(false)}><SendToBack className="size-4" /></IconButton>
        <div className="flex-1" />
        <IconButton label={t('common.delete')} onClick={onDelete} className="text-red-400"><Trash2 className="size-4" /></IconButton>
      </div>
      {l.type === 'text' && (
        <>
          <Textarea rows={3} value={l.text} onChange={(e) => onChange({ text: e.target.value })} dir="auto" aria-label={t('slides.text')} data-testid="img-text-input" />
          <div className="grid grid-cols-2 gap-2">
            <Input label={t('docs.fontSize')} type="number" value={l.fontSize} onChange={(e) => onChange({ fontSize: Math.max(6, +e.target.value || 6) })} dir="ltr" />
            {color(t('slides.color'), l.color, 'color')}
          </div>
          <div className="flex flex-wrap gap-1">
            <IconButton label={t('docs.bold')} active={l.bold} onClick={() => onChange({ bold: !l.bold })}><Bold className="size-4" /></IconButton>
            {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]] as const).map(([a, I]) => <IconButton key={a} label={a} active={(l.align || 'center') === a} onClick={() => onChange({ align: a })}><I className="size-4" /></IconButton>)}
          </div>
          <div className="grid grid-cols-2 gap-2 items-end">
            {color(t('img.outline'), l.outline, 'outline')}
            <Button size="sm" variant="ghost" disabled={!l.outline} onClick={() => onChange({ outline: null })}>{t('slides.noBg')}</Button>
          </div>
          <Toggle checked={!!l.shadow} onChange={(v) => onChange({ shadow: v })} label={t('img.shadow')} />
        </>
      )}
      {['rect', 'ellipse', 'line', 'star'].includes(l.type) && (
        <div className="grid grid-cols-2 gap-2">
          {color(t('slides.fill'), l.fill, 'fill')}
          {color(t('slides.stroke'), l.stroke, 'stroke')}
          <Input label={t('slides.strokeWidth')} type="number" value={l.strokeWidth ?? 0} onChange={(e) => onChange({ strokeWidth: Math.max(0, +e.target.value || 0), stroke: l.stroke || '#000000' })} dir="ltr" />
          {l.type === 'rect' && <Input label={t('img.radius')} type="number" value={l.radius ?? 0} onChange={(e) => onChange({ radius: Math.max(0, Math.min(50, +e.target.value || 0)) })} dir="ltr" />}
        </div>
      )}
      <label className="block"><span className="flex justify-between text-xs font-semibold text-muted mb-1"><span>{t('slides.rotation')}</span><span dir="ltr">{l.rotation}°</span></span><input type="range" min={-180} max={180} value={l.rotation} onChange={(e) => onChange({ rotation: +e.target.value })} className="w-full" /></label>
      <label className="block"><span className="flex justify-between text-xs font-semibold text-muted mb-1"><span>{t('slides.opacity')}</span><span dir="ltr">{Math.round(l.opacity * 100)}%</span></span><input type="range" min={0.05} max={1} step={0.05} value={l.opacity} onChange={(e) => onChange({ opacity: +e.target.value })} className="w-full" /></label>
    </div>
  );
}

function ExportPanel({ d, name, onSaved }: { d: Design; name: string; onSaved: () => void }) {
  const { t } = usePrefs();
  const toast = useToast();
  const [fmt, setFmt] = useState<'png' | 'jpg' | 'webp'>('png');
  const [q, setQ] = useState(90);
  const [w, setW] = useState(d.w);
  const [busy, setBusy] = useState<null | 'dl' | 'save'>(null);
  useEffect(() => setW(d.w), [d.w]);
  const h = Math.round((w / d.w) * d.h);
  const render = async () => {
    const c = document.createElement('canvas'); const k = w / d.w;
    c.width = Math.round(d.w * k); c.height = Math.round(d.h * k);
    await document.fonts?.load('700 40px Cairo').catch(() => {});
    await draw(c.getContext('2d')!, fmt === 'jpg' && !d.background ? { ...d, background: '#ffffff' } : d, k);
    return c;
  };
  const mime = fmt === 'jpg' ? 'image/jpeg' : `image/${fmt}`;
  const go = async (save: boolean) => {
    setBusy(save ? 'save' : 'dl');
    try {
      const c = await render();
      if (!save) { const b = await new Promise<Blob | null>((r) => c.toBlob(r, mime, q / 100)); if (!b) throw new Error('render'); downloadBlob(b, `${name}.${fmt}`); toast(t('studio.exported'), 'success'); }
      else {
        const png = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png')); if (!png) throw new Error('render');
        await runExport('/api/studio/export/images', imagesForm([png], { format: fmt, quality: q, name }), `${name}.${fmt}`, true);
        onSaved(); toast(t('studio.savedToast'), 'success');
      }
    } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(null); }
  };
  const estimate = useMemo(() => (fmt === 'png' ? null : Math.round(w * h * (fmt === 'jpg' ? 0.25 : 0.18) * (q / 90))), [w, h, fmt, q]);
  return (
    <div className="space-y-4" data-testid="img-export">
      <Select label={t('export.format')} value={fmt} onChange={(e) => setFmt(e.target.value as any)} className="w-full"><option value="png">PNG</option><option value="jpg">JPG</option><option value="webp">WebP</option></Select>
      {fmt !== 'png' && <label className="block"><span className="flex justify-between text-sm mb-1.5"><span>{t('export.quality')}</span><span className="text-brand">{q}%</span></span><input type="range" min={10} max={100} step={5} value={q} onChange={(e) => setQ(+e.target.value)} className="w-full" /></label>}
      <div>
        <p className="text-sm font-medium mb-1.5">{t('img.outputSize')}</p>
        <div className="grid grid-cols-2 gap-2">
          <Input type="number" label={t('quality.width')} value={w} min={16} max={8000} onChange={(e) => setW(Math.max(16, Math.min(8000, +e.target.value || 16)))} dir="ltr" />
          <Input type="number" label={t('quality.height')} value={h} readOnly dir="ltr" />
        </div>
        <div className="flex flex-wrap gap-1 mt-2">{[0.25, 0.5, 1, 2].map((k) => <button key={k} onClick={() => setW(Math.round(d.w * k))} className="h-7 px-2.5 rounded-lg border border-line text-xs font-semibold hover:bg-elevated" dir="ltr">{k * 100}%</button>)}</div>
        {estimate ? <p className="text-xs text-faint mt-1.5">{t('quality.estimated')} ≈ {(estimate / 1024 / 1024).toFixed(1)} MB</p> : null}
      </div>
      <div className="grid gap-2">
        <Button variant="primary" loading={busy === 'save'} disabled={!!busy} icon={<FolderPlus className="size-4" />} onClick={() => go(true)} data-testid="img-save">{t('studio.saveToFiles')}</Button>
        <Button variant="outline" loading={busy === 'dl'} disabled={!!busy} icon={<Download className="size-4" />} onClick={() => go(false)}>{t('common.download')}</Button>
      </div>
      {!d.base && d.layers.length === 0 && <p className="text-xs text-faint">{t('img.emptyHint')}</p>}
    </div>
  );
}
