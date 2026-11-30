import { NextResponse, type NextRequest } from 'next/server';
import { safeEqual, sha256Hex } from '@/lib/crypto';
import { getConnection } from '@/lib/google/connection';
import { syncInbound } from '@/lib/google/sync';
import { runAfterResponse } from '@/lib/jobs';
import { adminDb } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

/**
 * Notificaciones push de Google Calendar. No traen datos: solo avisan de que hay cambios.
 * Autenticidad: Google devuelve el ID del canal y el token secreto que registramos al crearlo (se compara el hash en tiempo constante).
 * Aunque se pierdan avisos, el sondeo periódico y la reconciliación diaria mantienen la sincronización.
 */
export async function POST(request: NextRequest) {
  const channelId = request.headers.get('x-goog-channel-id');
  const token = request.headers.get('x-goog-channel-token');
  const state = request.headers.get('x-goog-resource-state');
  const messageNumber = request.headers.get('x-goog-message-number') ?? '0';
  if (!channelId || !token) return new NextResponse(null, { status: 400 });

  const conn = await getConnection();
  if (!conn?.watch_channel_id || !conn.watch_token_hash || conn.watch_channel_id !== channelId || !safeEqual(sha256Hex(token), conn.watch_token_hash)) {
    return new NextResponse(null, { status: 404 }); // canal desconocido o caducado
  }

  const { error } = await adminDb().from('webhook_events').insert({
    provider: 'google_calendar', event_key: `${channelId}:${messageNumber}`,
    payload: { state, messageNumber }, status: state === 'sync' ? 'ignored' : 'received',
  });
  if (error?.code === '23505') return new NextResponse(null, { status: 200 }); // reentrega: ya tratada
  if (state === 'sync') return new NextResponse(null, { status: 200 });      // confirmación inicial del canal

  runAfterResponse('google_webhook_sync', () => syncInbound());
  return new NextResponse(null, { status: 200 });
}
