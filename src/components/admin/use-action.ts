'use client';
import { useState, useTransition } from 'react';
import { useToast } from '@/components/ui/toast';
import type { ActionResult } from '@/lib/action-result';

/** Ejecuta una acción de servidor con estado de carga, error en línea y avisos (toasts). */
export function useAction() {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const run = (fn: () => Promise<ActionResult>, onDone?: () => void) =>
    start(async () => {
      setError(null);
      setFields({});
      try {
        const r = await fn();
        if (r.ok) { toast(r.message, 'success'); if (r.warning) toast(r.warning, 'info'); onDone?.(); }
        else { setError(r.message); setFields(r.fields ?? {}); }
      } catch {
        setError('No se pudo completar la operación. Comprueba tu conexión e inténtalo de nuevo.');
      }
    });
  return { pending, error, fields, run, reset: () => { setError(null); setFields({}); } };
}
