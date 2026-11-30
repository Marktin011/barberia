import type { Metadata } from 'next';
import Link from 'next/link';
import { CancelFlow } from '@/components/booking/cancel-flow';
import { SetupNotice } from '@/components/setup-notice';
import { findBookingByToken } from '@/lib/booking-service';
import { loadSettings } from '@/lib/data/shop';
import { isSupabaseConfigured } from '@/lib/env';
import { formatLongDate, formatTime } from '@/lib/time';
import { formatDuration } from '@/lib/utils';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Tu cita', robots: { index: false, follow: false } };

const ERRORS: Record<string, string> = {
  too_late_to_cancel: 'Ya no se puede cancelar online. Contacta con la barbería.',
  token_expired: 'Este enlace ha caducado.',
  not_cancellable: 'Esta cita ya no se puede cancelar.',
  not_found: 'Este enlace no es válido.',
  server: 'No se pudo cancelar. Inténtalo de nuevo en unos minutos.',
};

export default async function BookingPage({ params, searchParams }: {
  params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }>;
}) {
  if (!isSupabaseConfigured()) return <SetupNotice />;
  const { token } = await params;
  const { error } = await searchParams;
  const [booking, settings] = await Promise.all([findBookingByToken(token), loadSettings()]);
  const tz = settings.timezone;
  const now = Date.now();

  const shell = (children: React.ReactNode) => (
    <main className="mx-auto grid min-h-dvh max-w-xl content-center px-6 py-16">
      <Link href="/" className="mb-10 font-display text-xl text-gold">{settings.name}</Link>
      {children}
    </main>
  );
  const contact = settings.phone ? <>Llama al <a className="text-gold" href={`tel:${settings.phone.replace(/\s/g, '')}`}>{settings.phone}</a>.</> : null;

  if (!booking) {
    return shell(<><h1 className="text-4xl">Enlace no válido</h1><p className="mt-4 text-white/70">Comprueba que has copiado el enlace completo. {contact}</p></>);
  }

  const summary = (
    <div className="panel mt-6 p-5">
      <p className="font-display text-2xl">{booking.service_name}</p>
      <p className="mt-1 capitalize text-gold">{formatLongDate(booking.start_at, tz)}, {formatTime(booking.start_at, tz)}</p>
      <p className="mt-1 text-sm text-mute">{formatDuration(booking.duration_minutes)}</p>
    </div>
  );

  if (booking.status === 'cancelled') {
    return shell(<>
      <h1 className="text-4xl">Cita cancelada</h1>
      <p className="mt-4 text-white/70">{booking.customer.first_name}, tu cita está cancelada y el horario ha quedado libre.</p>
      {summary}
      <Link href="/#reservar" className="btn btn-gold mt-8 self-start">Reservar otra cita</Link>
    </>);
  }
  if (new Date(booking.end_at).getTime() < now || booking.status !== 'confirmed') {
    return shell(<><h1 className="text-4xl">Esta cita ya ha pasado</h1>{summary}<Link href="/#reservar" className="btn btn-gold mt-8 self-start">Reservar otra cita</Link></>);
  }

  const deadline = new Date(booking.start_at).getTime() - settings.cancel_notice_hours * 3_600_000;
  const canCancel = now <= deadline && now < new Date(booking.cancel_token_expires_at).getTime();
  return shell(<>
    <h1 className="text-4xl">Hola, {booking.customer.first_name}</h1>
    <p className="mt-4 text-white/70">Esta es tu próxima cita.</p>
    {summary}
    {error && <p role="alert" className="mt-6 rounded border border-bad/40 px-4 py-3 text-sm text-bad">{ERRORS[error] ?? ERRORS.server}</p>}
    <div className="mt-8">
      {canCancel ? <CancelFlow token={token} /> : (
        <p className="text-sm text-white/65">
          Faltan menos de {settings.cancel_notice_hours} h para la cita, así que ya no se puede cancelar online. {contact}
        </p>
      )}
    </div>
  </>);
}
