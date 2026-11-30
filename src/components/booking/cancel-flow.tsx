'use client';
import { useState } from 'react';
import { SubmitButton } from '@/components/ui/submit-button';
import { cancelAction } from '@/app/cita/[token]/actions';

/** Cancelación en dos pasos: evita cancelar por error (y por vistas previas de enlaces, que solo hacen GET). */
export function CancelFlow({ token }: { token: string }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return <button type="button" onClick={() => setConfirming(true)} className="btn btn-danger">Cancelar mi cita</button>;
  }
  return (
    <form action={cancelAction} className="reveal space-y-4 border-l-2 border-bad pl-4">
      <input type="hidden" name="token" value={token} />
      <p className="text-white/80">¿Seguro que quieres cancelar? El hueco quedará libre para otra persona.</p>
      <div className="flex flex-wrap gap-3">
        <SubmitButton className="!bg-bad !text-white hover:!bg-bad/85" pendingText="Cancelando…">Sí, cancelar la cita</SubmitButton>
        <button type="button" onClick={() => setConfirming(false)} className="btn btn-line">No, mantenerla</button>
      </div>
    </form>
  );
}
