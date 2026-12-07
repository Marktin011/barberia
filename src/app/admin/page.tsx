import { AlertTriangle, CalendarClock, CalendarX2, Euro, MessageCircle, Users } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader, StatusBadge } from '@/components/admin/page-header';
import { requireAdmin } from '@/lib/auth';
import { decrypt } from '@/lib/crypto';
import { env } from '@/lib/env';
import { loadDashboard } from '@/lib/data/admin';
import { formatDateTime, formatTime } from '@/lib/time';
import { formatMoney } from '@/lib/utils';

export const metadata: Metadata = { title: 'Resumen' };

function Stat({ icon: Icon, label, value, hint }: { icon: typeof Users; label: string; value: string | number; hint?: string }) {
  return (
    <div className="panel p-5">
      <div className="flex items-center justify-between text-white/60"><span className="text-sm">{label}</span><Icon className="size-4 text-gold" /></div>
      <p className="mt-3 font-display text-4xl tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-mute">{hint}</p>}
    </div>
  );
}

export default async function Dashboard() {
  const { sb } = await requireAdmin();
  const d = await loadDashboard(sb);
  const max = Math.max(1, ...d.bars.map((b) => b.count));
  const nextToday = d.todayList.find((b) => b.status === 'confirmed' && new Date(b.end_at) > new Date());

  const alerts: { text: string; href: string }[] = [];
  if (!d.google) alerts.push({ text: 'Google Calendar no está conectado: las citas no se reflejan en tu calendario.', href: '/admin/configuracion#google' });
  else if (d.google.status !== 'active') alerts.push({ text: 'Google Calendar necesita reconectarse.', href: '/admin/configuracion#google' });
  if (d.failedSync) alerts.push({ text: `${d.failedSync} cita${d.failedSync > 1 ? 's' : ''} sin sincronizar con Google Calendar.`, href: '/admin/calendario' });
  if (d.failedMessages) alerts.push({ text: `${d.failedMessages} mensaje${d.failedMessages > 1 ? 's' : ''} de WhatsApp fallido${d.failedMessages > 1 ? 's' : ''}.`, href: '/admin/mensajes' });

  return (
    <div className="p-5 sm:p-8">
      <PageHeader title="Resumen" subtitle="Lo importante de hoy, de un vistazo." />

      {alerts.length > 0 && (
        <ul className="mb-8 space-y-2">
          {alerts.map((a) => (
            <li key={a.text}><Link href={a.href} className="flex items-center gap-3 rounded border border-warn/30 bg-warn/5 px-4 py-2.5 text-sm text-warn hover:bg-warn/10">
              <AlertTriangle className="size-4 shrink-0" /> {a.text}</Link></li>
          ))}
        </ul>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={CalendarClock} label="Citas de hoy" value={d.todayList.length} hint={nextToday ? `Próxima a las ${formatTime(nextToday.start_at, d.tz)}` : 'Sin más citas hoy'} />
        <Stat icon={Euro} label="Ingresos estimados del mes" value={formatMoney(d.revenueMonthCents)} hint={`Hoy: ${formatMoney(d.revenueTodayCents)}`} />
        <Stat icon={Users} label="Clientes" value={d.customers} />
        <Stat icon={CalendarX2} label="Canceladas (30 días)" value={d.cancelled30} />
      </div>

      <div className="mt-8 grid gap-6 xl:grid-cols-3">
        <section className="panel p-5 xl:col-span-2">
          <h2 className="mb-1 text-2xl">Recordatorios para mañana</h2>
          <p className="mb-4 text-sm text-mute">Un toque abre tu WhatsApp con el mensaje ya escrito; solo tienes que enviarlo.</p>
          {d.tomorrowList.length === 0 ? <p className="mb-8 text-white/55">No hay citas mañana.</p> : (
            <ul className="mb-8 divide-y divide-white/10">
              {d.tomorrowList.map((b) => {
                let cancel = '';
                try { cancel = `\n\nSi no puedes venir, cancela aquí: ${env.appUrl}/cita/${decrypt(b.cancel_token_ciphertext, 'cancel_token')}`; } catch { /* sin enlace */ }
                const text = `Hola, ${b.customer.first_name}. Te recordamos que mañana tienes una cita en ${d.shopName} a las ${formatTime(b.start_at, d.tz)} para ${b.service_name}. ¡Te esperamos!${cancel}`;
                return (
                  <li key={b.id} className="flex items-center gap-4 py-3">
                    <span className="w-14 font-display text-xl tabular-nums text-gold">{formatTime(b.start_at, d.tz)}</span>
                    <div className="min-w-0 flex-1"><p className="truncate">{b.customer.first_name} {b.customer.last_name}</p><p className="truncate text-sm text-mute">{b.service_name}</p></div>
                    <a className="btn btn-line btn-sm" target="_blank" rel="noreferrer" href={`https://wa.me/${b.customer.phone_e164.replace('+', '')}?text=${encodeURIComponent(text)}`}><MessageCircle className="size-3.5" /> Recordar</a>
                  </li>
                );
              })}
            </ul>
          )}

          <h2 className="mb-4 text-2xl">Hoy</h2>
          {d.todayList.length === 0 ? <p className="text-white/55">No hay citas para hoy.</p> : (
            <ul className="divide-y divide-white/10">
              {d.todayList.map((b) => (
                <li key={b.id} className="flex items-center gap-4 py-3">
                  <span className="w-14 font-display text-xl tabular-nums text-gold">{formatTime(b.start_at, d.tz)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{b.customer.first_name} {b.customer.last_name}</p>
                    <p className="truncate text-sm text-mute">{b.service_name}</p>
                  </div>
                  <StatusBadge status={b.status} />
                </li>
              ))}
            </ul>
          )}

          <h2 className="mb-4 mt-8 text-2xl">Próximas citas</h2>
          {d.upcoming.length === 0 ? <p className="text-white/55">No hay citas futuras.</p> : (
            <ul className="divide-y divide-white/10">
              {d.upcoming.map((b) => (
                <li key={b.id} className="flex items-center gap-4 py-3">
                  <span className="w-32 shrink-0 text-sm capitalize text-gold-soft">{formatDateTime(b.start_at, d.tz)}</span>
                  <div className="min-w-0 flex-1"><p className="truncate">{b.customer.first_name} {b.customer.last_name}</p><p className="truncate text-sm text-mute">{b.service_name}</p></div>
                  <span className="text-sm tabular-nums text-white/60">{formatMoney(b.service_price_cents)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-6">
          <section className="panel p-5">
            <h2 className="mb-4 text-2xl">Actividad (14 días)</h2>
            <div className="flex h-28 items-end gap-1" role="img" aria-label="Citas por día en los últimos 14 días">
              {d.bars.map((b) => (
                <div key={b.date} className="group relative flex-1" title={`${b.date}: ${b.count}`}>
                  <div className={b.date === d.today ? 'bg-gold' : 'bg-gold/40 group-hover:bg-gold/70'} style={{ height: `${Math.max(4, (b.count / max) * 100)}%` }} />
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-mute">Citas por día (sin canceladas)</p>
          </section>
          <section className="panel p-5">
            <h2 className="mb-4 text-2xl">Movimiento reciente</h2>
            {d.activity.length === 0 ? <p className="text-white/55">Todavía no hay actividad.</p> : (
              <ul className="space-y-3">
                {d.activity.map((a) => (
                  <li key={`${a.kind}-${a.b.id}`} className="text-sm">
                    <span className={a.kind === 'created' ? 'text-gold' : 'text-bad'}>{a.kind === 'created' ? 'Nueva reserva' : 'Cancelación'}</span>
                    <span className="text-white/80"> · {a.b.customer.first_name} {a.b.customer.last_name}</span>
                    <p className="text-xs text-mute">{a.b.service_name} · {formatDateTime(a.b.start_at, d.tz)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
