import type { Metadata } from 'next';
import { RetryButton } from '@/components/admin/forms/small-actions';
import { PageHeader } from '@/components/admin/page-header';
import { requireAdmin } from '@/lib/auth';
import { loadMessages } from '@/lib/data/admin';
import { formatDateTime } from '@/lib/time';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Mensajes' };

const KIND: Record<string, string> = {
  booking_confirmation: 'Confirmación al cliente', booking_reminder: 'Recordatorio 24 h', booking_cancelled_customer: 'Cancelación al cliente',
  barber_new_booking: 'Aviso de nueva reserva', barber_cancellation: 'Aviso de cancelación', test: 'Mensaje de prueba',
};
const STATUS: Record<string, [string, string]> = {
  sent: ['Enviado', 'text-gold'], delivered: ['Entregado', 'text-ok'], read: ['Leído', 'text-ok'], failed: ['Fallido', 'text-bad'],
  pending: ['Pendiente', 'text-warn'], processing: ['Enviando', 'text-warn'],
};

export default async function MessagesPage() {
  const { sb } = await requireAdmin();
  const { logs, queue, pendingCount, tz } = await loadMessages(sb);
  const failed = queue.filter((q) => q.status === 'failed');
  const pending = queue.filter((q) => q.status !== 'failed');

  return (
    <div className="p-5 sm:p-8">
      <PageHeader title="Mensajes" subtitle="Registro de avisos por correo y WhatsApp: enviados, pendientes y fallidos." />
      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <div className="panel p-4"><p className="text-sm text-mute">Pendientes de enviar</p><p className="mt-1 font-display text-3xl">{pendingCount}</p></div>
        <div className="panel p-4"><p className="text-sm text-mute">Fallidos</p><p className={cn('mt-1 font-display text-3xl', failed.length && 'text-bad')}>{failed.length}</p></div>
        <div className="panel p-4"><p className="text-sm text-mute">Últimos envíos registrados</p><p className="mt-1 font-display text-3xl">{logs.length}</p></div>
      </div>

      {failed.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-2xl">Fallidos</h2>
          <ul className="panel divide-y divide-white/[0.07]">
            {failed.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1"><p>{KIND[q.kind] ?? q.kind}</p><p className="truncate text-sm text-bad">{q.last_error ?? 'Error'}</p></div>
                <RetryButton id={q.id} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {pending.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-2xl">En cola</h2>
          <ul className="panel divide-y divide-white/[0.07]">
            {pending.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <span>{KIND[q.kind] ?? q.kind}</span>
                <span className="capitalize text-white/60">{formatDateTime(q.run_at, tz)} · intento {q.attempts}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="mb-3 text-2xl">Historial</h2>
        {logs.length === 0 ? <p className="text-white/60">Todavía no se ha enviado ningún mensaje.</p> : (
          <div className="panel overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <tbody className="divide-y divide-white/[0.07]">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-3 capitalize tabular-nums text-white/70">{formatDateTime(l.created_at, tz)}</td>
                    <td className="px-4 py-3">{KIND[l.kind] ?? l.kind}<span className="ml-2 rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-mute">{l.channel === 'email' ? 'Correo' : 'WhatsApp'}</span></td>
                    <td className="px-4 py-3 text-white/60">{l.to_phone}</td>
                    <td className={cn('px-4 py-3', STATUS[l.status]?.[1])}>{STATUS[l.status]?.[0] ?? l.status}{l.error_message ? <span className="block text-xs text-mute">{l.error_message}</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
