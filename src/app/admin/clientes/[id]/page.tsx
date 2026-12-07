import { MessageCircle } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { saveCustomerAction } from '@/app/admin/actions';
import { ActionForm, FieldError, TextField } from '@/components/admin/forms/action-form';
import { BlockCustomerButton } from '@/components/admin/forms/small-actions';
import { PageHeader, StatusBadge } from '@/components/admin/page-header';
import { requireAdmin } from '@/lib/auth';
import { loadCustomer } from '@/lib/data/admin';
import { formatPhone } from '@/lib/phone';
import { formatDateTime, formatShortDate } from '@/lib/time';
import { formatMoney } from '@/lib/utils';

export const metadata: Metadata = { title: 'Cliente' };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { sb } = await requireAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await loadCustomer(sb, id);
  if (!data) notFound();
  const { customer: c, bookings, stats, tz } = data;

  return (
    <div className="p-5 sm:p-8">
      <Link href="/admin/clientes" className="mb-4 inline-block text-sm text-mute hover:text-gold">← Todos los clientes</Link>
      <PageHeader title={`${c.first_name} ${c.last_name}`.trim()} subtitle={c.email ? `${formatPhone(c.phone_e164)} · ${c.email}` : formatPhone(c.phone_e164)}>
        <a className="btn btn-line btn-sm" target="_blank" rel="noreferrer" href={`https://wa.me/${c.phone_e164.replace('+', '')}`}><MessageCircle className="size-3.5" /> WhatsApp</a>
        <BlockCustomerButton id={c.id} blocked={c.is_blocked} />
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-4">
        {[['Visitas', stats?.visits ?? 0], ['Reservas (sin canceladas)', stats?.total_bookings ?? 0], ['Canceladas', stats?.cancelled_bookings ?? 0],
          ['Última cita', stats?.last_visit_at ? formatShortDate(stats.last_visit_at, tz) : '—']].map(([label, value]) => (
          <div key={label as string} className="panel p-4"><p className="text-sm text-mute">{label}</p><p className="mt-1 font-display text-3xl tabular-nums">{value}</p></div>
        ))}
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-[22rem_1fr]">
        <section className="panel p-5">
          <h2 className="mb-4 text-2xl">Datos</h2>
          <ActionForm action={saveCustomerAction} className="space-y-4">
            <>
              <input type="hidden" name="id" value={c.id} />
              <TextField name="first_name" label="Nombre" defaultValue={c.first_name} required />
              <TextField name="last_name" label="Apellidos" defaultValue={c.last_name} />
              <label className="block"><span className="label">Notas internas</span><textarea name="notes" defaultValue={c.notes} rows={4} maxLength={1000} className="field" /></label>
            </>
          </ActionForm>
          {c.is_blocked && <p className="mt-4 text-sm text-bad">Este cliente no puede reservar online. Puedes seguir creándole citas desde el panel.</p>}
        </section>

        <section>
          <h2 className="mb-4 text-2xl">Historial de reservas</h2>
          {bookings.length === 0 ? <p className="text-white/60">Sin reservas.</p> : (
            <div className="panel overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-sm">
                <tbody className="divide-y divide-white/[0.07]">
                  {bookings.map((b) => (
                    <tr key={b.id}>
                      <td className="px-4 py-3 capitalize tabular-nums">{formatDateTime(b.start_at, tz)}</td>
                      <td className="px-4 py-3">{b.service_name}</td>
                      <td className="px-4 py-3 tabular-nums text-white/70">{formatMoney(b.service_price_cents)}</td>
                      <td className="px-4 py-3"><StatusBadge status={b.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
