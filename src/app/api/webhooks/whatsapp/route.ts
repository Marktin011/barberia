import { NextResponse, type NextRequest } from 'next/server';
import { safeEqual, sha256Hex } from '@/lib/crypto';
import { env } from '@/lib/env';
import { adminDb } from '@/lib/supabase/admin';
import { errorMessage, safeLog } from '@/lib/utils';
import { verifyMetaSignature } from '@/lib/whatsapp/client';

export const dynamic = 'force-dynamic';

/** Verificación inicial del webhook (Meta envía hub.mode, hub.verify_token y hub.challenge). */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const expected = env.whatsapp.verifyToken;
  if (expected && p.get('hub.mode') === 'subscribe' && safeEqual(p.get('hub.verify_token') ?? '', expected)) {
    return new NextResponse(p.get('hub.challenge') ?? '', { status: 200, headers: { 'Content-Type': 'text/plain' } });
  }
  return new NextResponse('Forbidden', { status: 403 });
}

interface MetaStatus { id: string; status: string; timestamp?: string; errors?: { code?: number; title?: string; message?: string }[] }
interface MetaPayload { object?: string; entry?: { changes?: { value?: { statuses?: MetaStatus[]; messages?: unknown[] } }[] }[] }

// Un estado solo puede avanzar: sent → delivered → read. «failed» puede llegar en cualquier momento.
const UPGRADE_FROM: Record<string, string[]> = { delivered: ['sent'], read: ['sent', 'delivered'], failed: ['sent', 'delivered'] };

export async function POST(request: NextRequest) {
  const raw = await request.text(); // la firma se calcula sobre el cuerpo EXACTO recibido
  if (!verifyMetaSignature(raw, request.headers.get('x-hub-signature-256'), env.whatsapp.appSecret)) {
    return new NextResponse('Invalid signature', { status: 401 });
  }
  let payload: MetaPayload;
  try { payload = JSON.parse(raw) as MetaPayload; } catch { return new NextResponse('Bad request', { status: 400 }); }

  const statuses = (payload.entry ?? []).flatMap((e) => (e.changes ?? []).flatMap((c) => c.value?.statuses ?? []));
  const db = adminDb();
  // Se guarda solo lo necesario (sin teléfonos) y la clave única descarta reentregas idénticas de Meta.
  const { error: dupe } = await db.from('webhook_events').insert({
    provider: 'whatsapp', event_key: sha256Hex(raw),
    payload: { object: payload.object, statuses: statuses.map((s) => ({ id: s.id, status: s.status, timestamp: s.timestamp, error: s.errors?.[0]?.code })) },
  });
  if (dupe?.code === '23505') return new NextResponse('ok', { status: 200 });

  try {
    for (const s of statuses) {
      if (!(s.status in UPGRADE_FROM)) continue; // «sent» ya lo registra el propio envío
      const failure = s.errors?.[0];
      const q = db.from('notification_logs').update({
        status: s.status, ...(failure ? { error_code: String(failure.code ?? ''), error_message: (failure.message ?? failure.title ?? '').slice(0, 300) } : {}),
      }).eq('provider_message_id', s.id).in('status', UPGRADE_FROM[s.status]!);
      const { error } = await q;
      if (error) throw new Error(error.message);
    }
    await db.from('webhook_events').update({ status: 'processed', processed_at: new Date().toISOString() }).eq('provider', 'whatsapp').eq('event_key', sha256Hex(raw));
  } catch (e) {
    safeLog('whatsapp_webhook', { error: errorMessage(e).slice(0, 200) });
    await db.from('webhook_events').update({ status: 'failed', error: errorMessage(e).slice(0, 300) }).eq('provider', 'whatsapp').eq('event_key', sha256Hex(raw));
    return new NextResponse('Error', { status: 500 }); // Meta reintentará
  }
  return new NextResponse('ok', { status: 200 });
}
