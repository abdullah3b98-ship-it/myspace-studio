import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { Button, Input, Modal } from './ui';
import { useT } from '../lib/i18n';

interface PromptOpts { title: string; label?: string; value?: string; placeholder?: string; confirm?: string; type?: string }
interface ConfirmOpts { title: string; message?: string; confirm?: string; danger?: boolean }
interface Ctx { prompt: (o: PromptOpts) => Promise<string | null>; confirm: (o: ConfirmOpts) => Promise<boolean> }
const C = createContext<Ctx>(null as any);

type State = { kind: 'prompt'; opts: PromptOpts; resolve: (v: string | null) => void } | { kind: 'confirm'; opts: ConfirmOpts; resolve: (v: boolean) => void } | null;

export function DialogProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(null);
  const [value, setValue] = useState('');
  const t = useT();
  const prompt = useCallback((opts: PromptOpts) => new Promise<string | null>((resolve) => { setValue(opts.value ?? ''); setState({ kind: 'prompt', opts, resolve }); }), []);
  const confirm = useCallback((opts: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ kind: 'confirm', opts, resolve })), []);
  const close = (v: any) => { if (state) (state.resolve as any)(v); setState(null); };

  return (
    <C.Provider value={{ prompt, confirm }}>
      {children}
      {state?.kind === 'prompt' && (
        <Modal open size="sm" title={state.opts.title} onClose={() => close(null)}
          footer={<><Button variant="ghost" onClick={() => close(null)}>{t('common.cancel')}</Button><Button variant="primary" disabled={!value.trim()} onClick={() => close(value.trim())}>{state.opts.confirm ?? t('common.save')}</Button></>}>
          <form onSubmit={(e) => { e.preventDefault(); if (value.trim()) close(value.trim()); }}>
            <Input autoFocus label={state.opts.label} type={state.opts.type ?? 'text'} value={value} placeholder={state.opts.placeholder} onChange={(e) => setValue(e.target.value)}
              onFocus={(e) => { const dot = e.target.value.lastIndexOf('.'); e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length); }} />
          </form>
        </Modal>
      )}
      {state?.kind === 'confirm' && (
        <Modal open size="sm" title={state.opts.title} onClose={() => close(false)}
          footer={<><Button variant="ghost" onClick={() => close(false)}>{t('common.cancel')}</Button><Button autoFocus variant={state.opts.danger ? 'danger' : 'primary'} onClick={() => close(true)}>{state.opts.confirm ?? t('common.confirm')}</Button></>}>
          {state.opts.message && <p className="text-sm text-muted leading-relaxed">{state.opts.message}</p>}
        </Modal>
      )}
    </C.Provider>
  );
}
export const useDialogs = () => useContext(C);
