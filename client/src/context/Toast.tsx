import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

type Kind = 'success' | 'error' | 'info';
interface ToastItem { id: number; kind: Kind; text: string }
const Ctx = createContext<(text: string, kind?: Kind) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((text: string, kind: Kind = 'success') => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s.slice(-4), { id, kind, text }]);
    setTimeout(() => setItems((s) => s.filter((x) => x.id !== id)), kind === 'error' ? 6500 : 4000);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="fixed z-[100] bottom-4 start-1/2 -translate-x-1/2 rtl:translate-x-1/2 flex flex-col gap-2 w-[min(92vw,420px)] pointer-events-none">
        {items.map((t) => {
          const Icon = t.kind === 'success' ? CheckCircle2 : t.kind === 'error' ? AlertTriangle : Info;
          return (
            <div key={t.id} role="status" className="anim-pop pointer-events-auto flex items-start gap-3 rounded-xl border border-line bg-elevated/95 backdrop-blur px-4 py-3 shadow-2xl">
              <Icon className={`size-5 shrink-0 mt-0.5 ${t.kind === 'success' ? 'text-emerald-400' : t.kind === 'error' ? 'text-red-400' : 'text-brand'}`} />
              <p className="text-sm flex-1 leading-relaxed">{t.text}</p>
              <button onClick={() => setItems((s) => s.filter((x) => x.id !== t.id))} className="text-faint hover:text-fg"><X className="size-4" /></button>
            </div>
          );
        })}
      </div>
    </Ctx.Provider>
  );
}
export const useToast = () => useContext(Ctx);
