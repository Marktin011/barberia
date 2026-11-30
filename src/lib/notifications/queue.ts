import 'server-only';
import { decrypt } from '@/lib/crypto';
import { isEncryptionConfigured, isWhatsAppConfigured } from '@/lib/env';
import { toWhatsAppId } from '@/lib/phone';
import { adminDb } from '@/lib/supabase/admin';
import { loadSettings } from '@/lib/data/shop';
import { errorMessage, safeLog } from '@/lib/utils';
import { sendTemplate } from '@/lib/whatsapp/client';
import { renderMessage } from '@/lib/whatsapp/templates';
import type { BookingWithCustomer, BusinessSettings, NotificationQueueRow } from '@/types/db';

export interface QueueSummary { claimed: number; sent: number; retried: number; failed: number; cancelled: number; skipped?: string }

/** Reintentos con espera creciente: 1 min, 5 min, 15 min, 1 h, 6 h. */
export const backoffMs = (attempt: number) => [60_000, 300_000, 900_000, 3_600_000, 21_600_000][Math.max(attempt - 1, 0)] ?? 21_600_000;

const BOOKING_BOUND: NotificationQueueRow['kind'][] = ['booking_confirmation', 'booking_reminder', 'barber_new_booking'];

async function finish(id: string, patch: Record<string, unknown>) {
  const db = adminDb();
  for (let i = 0; i < 3; i++) {
    const { error } = await db.from('notification_queue').update(patch).eq('id', id);
    if (!error) return;
    await new Promise((r) => setTimeout(r, 200 * (i + 1)));
  }
  safeLog('queue_finish_failed', { id });
}

async function log(row: NotificationQueueRow, fields: Record<string, unknown>) {
  const { error } = await adminDb().from('notification_logs').insert({
    queue_id: row.id, booking_id: row.booking_id, kind: row.kind, recipient: row.recipient, attempt: row.attempts, ...fields,
  });
  if (error) safeLog('log_insert_failed', { error: error.message });
}

async function processOne(row: NotificationQueueRow, settings: BusinessSettings, now: Date): Promise<'sent' | 'retried' | 'failed' | 'cancelled'> {
  const db = adminDb();
  const cancel = async (reason: string) => { await finish(row.id, { status: 'cancelled', last_error: reason, locked_at: null }); return 'cancelled' as const; };

  const { data } = await db.from('bookings').select('*, customer:customers(*)').eq('id', row.booking_id).maybeSingle();
  const booking = data as BookingWithCustomer | null;
  if (!booking) return cancel('booking_missing');
  if (BOOKING_BOUND.includes(row.kind) && booking.status === 'cancelled') return cancel('booking_cancelled');
  if (row.kind === 'booking_reminder') {
    if (!settings.whatsapp_send_reminders) return cancel('reminders_disabled');
    if (booking.status !== 'confirmed' || new Date(booking.start_at) <= now) return cancel('reminder_not_applicable');
  }
  if (row.recipient === 'barber' && (!settings.whatsapp_notify_barber || !settings.barber_phone)) return cancel('barber_notifications_off');

  const toE164 = row.recipient === 'customer' ? booking.customer.phone_e164 : settings.barber_phone;
  let message;
  try {
    message = renderMessage(row.kind, {
      shopName: settings.name, customerFirstName: booking.customer.first_name,
      customerFullName: `${booking.customer.first_name} ${booking.customer.last_name}`.trim(),
      customerPhoneE164: booking.customer.phone_e164, serviceName: booking.service_name, startAt: booking.start_at,
      timezone: settings.timezone, cancelToken: decrypt(booking.cancel_token_ciphertext, 'cancel_token'),
    });
  } catch (e) {
    await log(row, { to_phone: toE164, template_name: row.kind, status: 'failed', error_code: 'render', error_message: errorMessage(e).slice(0, 300) });
    await finish(row.id, { status: 'failed', last_error: 'No se pudo preparar el mensaje', locked_at: null });
    return 'failed';
  }

  const result = await sendTemplate({ to: toWhatsAppId(toE164), ...message });
  if (result.ok) {
    await log(row, { to_phone: toE164, template_name: message.template, status: 'sent', provider_message_id: result.messageId });
    await finish(row.id, { status: 'sent', sent_at: new Date().toISOString(), last_error: null, locked_at: null });
    return 'sent';
  }
  await log(row, { to_phone: toE164, template_name: message.template, status: 'failed', error_code: result.code, error_message: result.message });
  if (result.retryable && row.attempts < row.max_attempts) {
    await finish(row.id, { status: 'pending', run_at: new Date(now.getTime() + backoffMs(row.attempts)).toISOString(), last_error: `${result.code}: ${result.message}`, locked_at: null });
    return 'retried';
  }
  await finish(row.id, { status: 'failed', last_error: `${result.code}: ${result.message}`, locked_at: null });
  return 'failed';
}

/** Procesa la cola: reclama filas con SKIP LOCKED (sin duplicados entre workers) y las envía. */
export async function processNotificationQueue(opts: { limit?: number; now?: Date } = {}): Promise<QueueSummary> {
  const now = opts.now ?? new Date();
  const summary: QueueSummary = { claimed: 0, sent: 0, retried: 0, failed: 0, cancelled: 0 };
  const db = adminDb();

  // Avisos que ya no tienen sentido (p. ej. WhatsApp estuvo apagado) caducan en vez de enviarse tarde.
  await db.from('notification_queue').update({ status: 'cancelled', last_error: 'expired' })
    .eq('status', 'pending').neq('kind', 'booking_reminder').lt('run_at', new Date(now.getTime() - 6 * 3_600_000).toISOString());

  const settings = await loadSettings();
  if (!settings.whatsapp_enabled) return { ...summary, skipped: 'whatsapp_disabled' };
  if (!isWhatsAppConfigured()) return { ...summary, skipped: 'whatsapp_not_configured' };
  if (!isEncryptionConfigured()) return { ...summary, skipped: 'encryption_not_configured' };

  const { data, error } = await db.rpc('claim_notifications', { p_limit: opts.limit ?? 10 });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as NotificationQueueRow[];
  summary.claimed = rows.length;
  for (const row of rows) {
    try {
      const outcome = await processOne(row, settings, now);
      summary[outcome] += 1;
    } catch (e) {
      safeLog('queue_process_error', { id: row.id, error: errorMessage(e) });
      await finish(row.id, { status: 'pending', run_at: new Date(now.getTime() + backoffMs(row.attempts)).toISOString(), last_error: 'Error interno', locked_at: null });
      summary.retried += 1;
    }
  }
  return summary;
}

/** Reintento manual desde el panel. */
export async function requeueNotification(id: string): Promise<void> {
  const { error } = await adminDb().from('notification_queue')
    .update({ status: 'pending', attempts: 0, run_at: new Date().toISOString(), last_error: null, locked_at: null })
    .eq('id', id).in('status', ['failed', 'cancelled']);
  if (error) throw new Error(error.message);
}
