'use client';
import { createContext, useContext, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { useToast } from '@/components/ui/toast';
import { Spinner } from '@/components/ui/spinner';
import type { ActionResult } from '@/lib/action-result';

type FormAction = (prev: ActionResult | null, formData: FormData) => Promise<ActionResult>;

const FieldErrors = createContext<Record<string, string>>({});

/** Error de un campo concreto (lo rellena el ActionForm que lo contiene). */
export function FieldError({ name }: { name: string }) {
  const message = useContext(FieldErrors)[name];
  return message ? <p className="error-text">{message}</p> : null;
}

/**
 * Formulario con acción de servidor. Se envía por onSubmit (no por action=) para que React NO borre lo escrito
 * cuando hay un error de validación. Muestra errores por campo y avisos al guardar.
 */
export function ActionForm({ action, children, submit = 'Guardar cambios', className }: {
  action: FormAction; children: ReactNode; submit?: string; className?: string;
}) {
  const toast = useToast();
  const [state, setState] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    start(async () => {
      try {
        const result = await action(null, data);
        setState(result);
        if (result.ok) { toast(result.message, 'success'); if (result.warning) toast(result.warning, 'info'); }
      } catch {
        setState({ ok: false, message: 'No se pudo guardar. Comprueba tu conexión e inténtalo de nuevo.' });
      }
    });
  }
  const fields = state && !state.ok ? state.fields ?? {} : {};
  return (
    <form onSubmit={onSubmit} className={className}>
      <FieldErrors.Provider value={fields}>{children}</FieldErrors.Provider>
      {state && !state.ok && <p role="alert" className="mt-4 text-sm text-bad">{state.message}</p>}
      <div className="mt-5"><button className="btn btn-gold" disabled={pending}>{pending && <Spinner />} {submit}</button></div>
    </form>
  );
}

export function TextField({ name, label, defaultValue, error, help, type = 'text', ...rest }: {
  name: string; label: string; defaultValue?: string | number; error?: string | undefined; help?: string; type?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'name' | 'defaultValue' | 'type'>) {
  const fromForm = useContext(FieldErrors)[name];
  const shown = error ?? fromForm;
  return (
    <label className="block">
      <span className="label">{label}</span>
      <input name={name} type={type} defaultValue={defaultValue} className="field" aria-invalid={Boolean(shown)} {...rest} />
      {shown ? <p className="error-text">{shown}</p> : help ? <p className="help">{help}</p> : null}
    </label>
  );
}
