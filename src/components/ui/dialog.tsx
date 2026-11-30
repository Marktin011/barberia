'use client';
import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Diálogo modal nativo (<dialog>): foco atrapado, Escape y semántica accesible sin dependencias. */
export function Dialog({ open, onClose, title, children, wide = false }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog ref={ref} onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      aria-labelledby="dialog-title"
      className={cn('reveal m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-md border border-white/12 bg-carbon-2 p-0 shadow-2xl shadow-black/60', wide ? 'max-w-2xl' : 'max-w-md')}>
      {open && (
        <div className="p-5 sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-4">
            <h2 id="dialog-title" className="text-2xl">{title}</h2>
            <button onClick={onClose} aria-label="Cerrar" className="rounded p-1 text-mute hover:text-white"><X className="size-5" /></button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
