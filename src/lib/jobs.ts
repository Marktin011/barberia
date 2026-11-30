import 'server-only';
import { after } from 'next/server';
import { getConnection } from '@/lib/google/connection';
import { ensureWatch, syncBookingToGoogle, syncDueBookings, syncInbound } from '@/lib/google/sync';
import { processNotificationQueue } from '@/lib/notifications/queue';
import { adminDb } from '@/lib/supabase/admin';
import { errorMessage, safeLog } from '@/lib/utils';

/** Ejecuta trabajo después de responder al usuario (waitUntil en Vercel); nunca rompe la respuesta. */
export function runAfterResponse(label: string, fn: () => Promise<unknown>): void {
  after(async () => {
    try { await fn(); } catch (e) { safeLog(label, { error: errorMessage(e) }); }
  });
}

/** Efectos de una reserva nueva/modificada/cancelada: enviar WhatsApp y reflejarla en Google Calendar. */
export function scheduleBookingSideEffects(bookingId: string): void {
  runAfterResponse('notifications_after_booking', () => processNotificationQueue({ limit: 10 }));
  runAfterResponse('google_after_booking', () => syncBookingToGoogle(bookingId));
}

/** Tarea periódica (cada minuto con pg_cron / Vercel Pro; diaria como mínimo en Vercel Hobby). */
export async function runTick(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try { out[name] = await fn(); } catch (e) { out[name] = { error: errorMessage(e).slice(0, 200) }; safeLog(`tick_${name}`, { error: errorMessage(e) }); }
  };

  await step('notifications', () => processNotificationQueue({ limit: 25 }));
  await step('calendar_outbound', () => syncDueBookings(20));
  await step('calendar_inbound', async () => {
    const conn = await getConnection();
    if (!conn || conn.status !== 'active') return 'no_connection';
    await ensureWatch();
    const lastFull = conn.last_full_sync_at ? Date.parse(conn.last_full_sync_at) : 0;
    // Reconciliación completa cada 24 h (y siempre que falte el syncToken) por si se perdió alguna notificación.
    return syncInbound({ forceFull: !conn.sync_token || Date.now() - lastFull > 24 * 3_600_000 });
  });
  await step('housekeeping', async () => {
    const db = adminDb();
    const day = 86_400_000;
    await db.from('rate_limits').delete().lt('window_start', new Date(Date.now() - 2 * day).toISOString());
    await db.from('webhook_events').delete().lt('received_at', new Date(Date.now() - 30 * day).toISOString());
    return 'ok';
  });
  return out;
}
