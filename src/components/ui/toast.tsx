'use client';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Tone = 'success' | 'error' | 'info';
interface ToastItem { id: number; message: string; tone: Tone }
const ToastContext = createContext<(message: string, tone?: Tone) => void>(() => undefined);

export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const push = useCallback((message: string, tone: Tone = 'info') => {
    const id = Date.now() + Math.random();
    setItems((l) => [...l.slice(-3), { id, message, tone }]);
    setTimeout(() => dismiss(id), tone === 'error' ? 7000 : 4000);
  }, [dismiss]);
  const value = useMemo(() => push, [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-[100] flex flex-col items-center gap-2 px-4 md:bottom-6">
        {items.map((t) => (
          <div key={t.id} role="status"
            className={cn('reveal pointer-events-auto flex max-w-md items-start gap-3 rounded-md border bg-carbon-2 px-4 py-3 text-sm shadow-2xl shadow-black/50',
              t.tone === 'error' ? 'border-bad/50' : t.tone === 'success' ? 'border-ok/40' : 'border-white/15')}>
            {t.tone === 'error' ? <AlertCircle className="mt-0.5 size-4 shrink-0 text-bad" /> : <CheckCircle2 className={cn('mt-0.5 size-4 shrink-0', t.tone === 'success' ? 'text-ok' : 'text-gold')} />}
            <span className="flex-1">{t.message}</span>
            <button onClick={() => dismiss(t.id)} aria-label="Cerrar aviso" className="text-mute hover:text-white"><X className="size-4" /></button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
