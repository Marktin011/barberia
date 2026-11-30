import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { loadAvailability } from '@/lib/data/availability';
import { isSupabaseConfigured } from '@/lib/env';
import { isISODate } from '@/lib/time';
import { safeLog, errorMessage } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const query = z.object({
  serviceId: z.uuid(),
  from: z.string().refine(isISODate),
  to: z.string().refine(isISODate),
});

export async function GET(request: NextRequest) {
  const noStore = { 'Cache-Control': 'no-store' };
  if (!isSupabaseConfigured()) return NextResponse.json({ ok: false, message: 'Servicio no configurado.' }, { status: 503, headers: noStore });
  const parsed = query.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ ok: false, message: 'Parámetros no válidos.' }, { status: 400, headers: noStore });
  try {
    const result = await loadAvailability(parsed.data.serviceId, parsed.data.from, parsed.data.to);
    if (!result) return NextResponse.json({ ok: false, message: 'Servicio no disponible.' }, { status: 404, headers: noStore });
    return NextResponse.json({ ok: true, ...result }, { headers: noStore });
  } catch (e) {
    safeLog('availability', { error: errorMessage(e) });
    return NextResponse.json({ ok: false, message: 'No se pudo calcular la disponibilidad.' }, { status: 500, headers: noStore });
  }
}
