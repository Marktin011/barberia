'use client';
import { Plug, RefreshCw, Send, Trash2, Unplug } from 'lucide-react';
import { useState } from 'react';
import { deleteBlockAction, disconnectGoogleAction, resyncGoogleAction, testEmailAction, testWhatsAppAction } from '@/app/admin/actions';
import { BlockDialog } from '@/components/admin/calendar/dialogs';
import { useAction } from '@/components/admin/use-action';
import { Spinner } from '@/components/ui/spinner';

export function GoogleControls({ connected, needsReconnect }: { connected: boolean; needsReconnect: boolean }) {
  const sync = useAction();
  const off = useAction();
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="mt-5 space-y-3">
      <div className="flex flex-wrap gap-2">
        {(!connected || needsReconnect) && <a href="/api/google/connect" className="btn btn-gold"><Plug className="size-4" /> {needsReconnect ? 'Reconectar Google Calendar' : 'Conectar Google Calendar'}</a>}
        {connected && <button className="btn btn-line" disabled={sync.pending} onClick={() => sync.run(resyncGoogleAction)}>{sync.pending ? <Spinner /> : <RefreshCw className="size-4" />} Sincronizar ahora</button>}
        {connected && !confirm && <button className="btn btn-danger" onClick={() => setConfirm(true)}><Unplug className="size-4" /> Desconectar</button>}
      </div>
      {confirm && (
        <div className="reveal rounded border border-bad/40 p-4 text-sm">
          <p className="text-white/80">Se dejará de sincronizar y se revocará el acceso en Google. Los eventos ya creados permanecen en tu calendario.</p>
          <div className="mt-3 flex gap-2"><button className="btn btn-danger btn-sm" disabled={off.pending} onClick={() => off.run(disconnectGoogleAction, () => setConfirm(false))}>{off.pending && <Spinner />} Sí, desconectar</button>
            <button className="btn btn-line btn-sm" onClick={() => setConfirm(false)}>Cancelar</button></div>
        </div>
      )}
      {(sync.error || off.error) && <p role="alert" className="text-sm text-bad">{sync.error ?? off.error}</p>}
    </div>
  );
}

export function TestEmailButton() {
  const { pending, error, run } = useAction();
  return (
    <div>
      <button type="button" className="btn btn-line" disabled={pending} onClick={() => run(testEmailAction)}>{pending ? <Spinner /> : <Send className="size-4" />} Enviar correo de prueba</button>
      {error && <p role="alert" className="mt-2 text-sm text-bad">{error}</p>}
    </div>
  );
}

export function TestWhatsAppButton() {
  const { pending, error, run } = useAction();
  return (
    <div>
      <button type="button" className="btn btn-line" disabled={pending} onClick={() => run(testWhatsAppAction)}>{pending ? <Spinner /> : <Send className="size-4" />} Probar conexión</button>
      {error && <p role="alert" className="mt-2 text-sm text-bad">{error}</p>}
    </div>
  );
}

export interface BlockRow { id: string; kind: string; title: string; label: string; when: string }

export function BlockList({ blocks, today }: { blocks: BlockRow[]; today: string }) {
  const [open, setOpen] = useState(false);
  const del = useAction();
  return (
    <div>
      {blocks.length === 0 ? <p className="text-sm text-white/60">No hay descansos ni vacaciones programados.</p> : (
        <ul className="divide-y divide-white/[0.07]">
          {blocks.map((b) => (
            <li key={b.id} className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1"><p>{b.title || b.label}</p><p className="text-sm capitalize text-mute">{b.label} · {b.when}</p></div>
              <button aria-label={`Eliminar ${b.title || b.label}`} className="p-2 text-mute hover:text-bad" disabled={del.pending} onClick={() => del.run(() => deleteBlockAction(b.id))}><Trash2 className="size-4" /></button>
            </li>
          ))}
        </ul>
      )}
      {del.error && <p role="alert" className="mt-2 text-sm text-bad">{del.error}</p>}
      <button className="btn btn-line mt-4" onClick={() => setOpen(true)}>Añadir descanso o vacaciones</button>
      {open && <BlockDialog key={today} open onClose={() => setOpen(false)} initialDate={today} initialTime="14:00" />}
    </div>
  );
}
