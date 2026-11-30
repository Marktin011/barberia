import { NextResponse, type NextRequest } from 'next/server';
import { BookingError, createPublicBooking } from '@/lib/booking-service';
import { isSupabaseConfigured } from '@/lib/env';
import { clientIp } from '@/lib/rate-limit';
import { errorMessage, safeLog } from '@/lib/utils';

export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: false, message: 'La reserva online no está disponible todavía.' }, { status: 503, headers: noStore });
  }
  // Solo peticiones del propio sitio (frena formularios alojados en otros dominios).
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== request.headers.get('host')) {
    return NextResponse.json({ ok: false, message: 'Origen no permitido.' }, { status: 403, headers: noStore });
  }
  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > 8192) return NextResponse.json({ ok: false, message: 'Petición demasiado grande.' }, { status: 413, headers: noStore });

  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ ok: false, message: 'Petición no válida.' }, { status: 400, headers: noStore }); }

  try {
    const { booking, cancelToken } = await createPublicBooking(body, clientIp(request.headers));
    return NextResponse.json({
      ok: true,
      booking: { id: booking.id, serviceName: booking.service_name, startAt: booking.start_at, durationMinutes: booking.duration_minutes },
      cancelPath: `/cita/${cancelToken}`,
    }, { status: 201, headers: noStore });
  } catch (e) {
    if (e instanceof BookingError) {
      return NextResponse.json({ ok: false, code: e.code, message: e.message, fields: e.fields }, { status: e.status, headers: noStore });
    }
    safeLog('create_booking', { error: errorMessage(e) });
    return NextResponse.json({ ok: false, message: 'Error inesperado. Inténtalo de nuevo.' }, { status: 500, headers: noStore });
  }
}
