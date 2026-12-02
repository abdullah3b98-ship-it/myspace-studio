import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X } from 'lucide-react';

const cx = (...c: unknown[]) => c.filter(Boolean).join(' ');
export { cx };

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
export function Button({ variant = 'secondary', size = 'md', loading, icon, children, className, ...p }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' | 'lg'; loading?: boolean; icon?: ReactNode }) {
  const v = {
    primary: 'grad text-white shadow-lg shadow-blue-600/20 hover:brightness-110',
    secondary: 'bg-elevated text-fg hover:bg-line',
    ghost: 'text-muted hover:text-fg hover:bg-elevated',
    danger: 'bg-red-500/90 text-white hover:bg-red-500',
    outline: 'border border-line text-fg hover:bg-elevated',
  }[variant];
  const s = { sm: 'h-8 px-3 text-xs gap-1.5', md: 'h-10 px-4 text-sm gap-2', lg: 'h-12 px-6 text-base gap-2' }[size];
  return (
    <button {...p} disabled={p.disabled || loading}
      className={cx('inline-flex items-center justify-center rounded-xl font-semibold transition-all duration-150 active:scale-[.98] disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap', v, s, className)}>
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function IconButton({ label, children, className, active, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button {...p} aria-label={label} title={label}
      className={cx('inline-flex items-center justify-center size-9 rounded-xl transition-colors disabled:opacity-40', active ? 'bg-brand/15 text-brand' : 'text-muted hover:text-fg hover:bg-elevated', className)}>
      {children}
    </button>
  );
}

export function Input({ label, hint, error, icon, className, ...p }: InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string; error?: string; icon?: ReactNode }) {
  return (
    <label className="block">
      {label && <span className="block text-sm font-medium mb-1.5 text-fg/90">{label}</span>}
      <span className="relative block">
        {icon && <span className="absolute inset-y-0 start-3 flex items-center text-faint pointer-events-none">{icon}</span>}
        <input {...p} className={cx('w-full h-11 rounded-xl bg-panel border border-line px-3.5 text-sm outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/25 placeholder:text-faint', icon && 'ps-10', error && 'border-red-500/70', className)} />
      </span>
      {error ? <span className="block text-xs text-red-400 mt-1">{error}</span> : hint ? <span className="block text-xs text-faint mt-1">{hint}</span> : null}
    </label>
  );
}

export function Textarea({ label, className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string }) {
  return (
    <label className="block">
      {label && <span className="block text-sm font-medium mb-1.5">{label}</span>}
      <textarea {...p} className={cx('w-full rounded-xl bg-panel border border-line px-3.5 py-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/25 placeholder:text-faint resize-y min-h-24', className)} />
    </label>
  );
}

export function Select({ label, className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  return (
    <label className="block">
      {label && <span className="block text-sm font-medium mb-1.5">{label}</span>}
      <select {...p} className={cx('h-10 rounded-xl bg-panel border border-line px-3 text-sm outline-none focus:border-brand cursor-pointer', className)}>{children}</select>
    </label>
  );
}

export function Toggle({ checked, onChange, label, desc, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; desc?: string; disabled?: boolean }) {
  return (
    <label className={cx('flex items-center justify-between gap-4 cursor-pointer', disabled && 'opacity-50 pointer-events-none')}>
      {(label || desc) && <span><span className="block text-sm font-medium">{label}</span>{desc && <span className="block text-xs text-faint mt-0.5">{desc}</span>}</span>}
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={cx('relative shrink-0 w-11 h-6 rounded-full transition-colors', checked ? 'bg-brand' : 'bg-line')}>
        <span className={cx('absolute top-0.5 size-5 rounded-full bg-white shadow transition-all', checked ? 'start-[22px]' : 'start-0.5')} />
      </button>
    </label>
  );
}

export function Spinner({ className }: { className?: string }) { return <Loader2 className={cx('animate-spin text-brand', className ?? 'size-6')} />; }

export function Progress({ value, className, indeterminate }: { value: number; className?: string; indeterminate?: boolean }) {
  return (
    <div className={cx('h-1.5 w-full rounded-full bg-line overflow-hidden', className)}>
      <div className={cx('h-full grad rounded-full transition-[width] duration-300', indeterminate && 'indeterminate w-full')} style={indeterminate ? undefined : { width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Badge({ children, color, className }: { children: ReactNode; color?: string; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold', className)} style={color ? { background: `${color}22`, color } : undefined}>{children}</span>;
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('rounded-2xl border border-line bg-card', className)}>{children}</div>;
}

export function EmptyState({ icon, title, desc, action }: { icon: ReactNode; title: string; desc?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-16 px-6 anim-in">
      <div className="size-16 rounded-2xl bg-elevated flex items-center justify-center text-brand mb-4">{icon}</div>
      <h3 className="text-lg font-bold">{title}</h3>
      {desc && <p className="text-sm text-muted mt-1 max-w-md">{desc}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, size = 'md', bare }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl'; bare?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const w = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size];
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onMouseDown={onClose} />
      <div role="dialog" aria-modal className={cx('relative w-full anim-pop bg-panel border border-line shadow-2xl rounded-t-2xl sm:rounded-2xl max-h-[92vh] flex flex-col', w)}>
        {!bare && (
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-line">
            <h2 className="text-base font-bold truncate">{title}</h2>
            <IconButton label="Close" onClick={onClose}><X className="size-5" /></IconButton>
          </div>
        )}
        <div className={cx('overflow-y-auto', !bare && 'px-5 py-4')}>{children}</div>
        {footer && <div className="px-5 py-3.5 border-t border-line flex flex-wrap items-center justify-end gap-2">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export interface MenuItem { label: string; icon?: ReactNode; onClick: () => void; danger?: boolean; hidden?: boolean; divider?: boolean }
export function Menu({ trigger, items, align = 'end' }: { trigger: (open: () => void) => ReactNode; items: MenuItem[]; align?: 'start' | 'end' }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number; up: boolean }>({ x: 0, y: 0, up: false });
  const ref = useRef<HTMLSpanElement>(null);
  const openMenu = () => {
    const r = ref.current!.getBoundingClientRect();
    const rtl = document.documentElement.dir === 'rtl';
    const endSide = align === 'end' ? !rtl : rtl;
    setPos({ x: endSide ? r.right : r.left, y: r.bottom, up: window.innerHeight - r.bottom < 320 });
    setOpen(true);
  };
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener('scroll', close, true); window.addEventListener('resize', close);
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [open]);
  const rtl = document.documentElement.dir === 'rtl';
  const endSide = align === 'end' ? !rtl : rtl;
  return (
    <span ref={ref} className="inline-flex" onClick={(e) => e.stopPropagation()}>
      {trigger(openMenu)}
      {open && createPortal(
        <div className="fixed inset-0 z-[80]" onMouseDown={() => setOpen(false)} onContextMenu={(e) => { e.preventDefault(); setOpen(false); }}>
          <div role="menu" onMouseDown={(e) => e.stopPropagation()}
            className="absolute min-w-52 max-h-[70vh] overflow-y-auto anim-pop rounded-xl border border-line bg-elevated shadow-2xl py-1.5"
            style={{ [endSide ? 'right' : 'left']: endSide ? window.innerWidth - pos.x : pos.x, [pos.up ? 'bottom' : 'top']: pos.up ? window.innerHeight - pos.y + 40 : pos.y + 4 } as any}>
            {items.filter((i) => !i.hidden).map((i, k) => i.divider ? <div key={k} className="my-1 border-t border-line" /> : (
              <button key={k} role="menuitem" onClick={() => { setOpen(false); i.onClick(); }}
                className={cx('w-full flex items-center gap-2.5 px-3.5 py-2 text-sm text-start hover:bg-line/60 transition-colors', i.danger ? 'text-red-400' : 'text-fg')}>
                <span className="size-4 shrink-0 [&>svg]:size-4 opacity-80">{i.icon}</span>{i.label}
              </button>
            ))}
          </div>
        </div>, document.body)}
    </span>
  );
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; title?: string }[] }) {
  return (
    <div className="inline-flex rounded-xl bg-elevated p-1 gap-1">
      {options.map((o) => (
        <button key={o.value} title={o.title} onClick={() => onChange(o.value)}
          className={cx('h-8 px-3 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5', value === o.value ? 'bg-panel text-fg shadow' : 'text-muted hover:text-fg')}>{o.label}</button>
      ))}
    </div>
  );
}
