import 'server-only';
import { decrypt } from '@/lib/crypto';
import { sendEmail } from '@/lib/email/client';
import { renderEmail } from '@/lib/email/templates';
import { env, isEmailConfigured, isEncryptionConfigured, isWhatsAppConfigured } from '@/lib/env';
import { formatPhone, toWhatsAppId } from '@/lib/phone';
import { adminDb } from '@/lib/supabase/admin';
import { loadSettings } from '@/lib/data/shop';
import { errorMessage, safeLog } from '@/lib/utils';
import { sendTemplate } from '@/lib/whatsapp/client';
import { renderMessage } from '@/lib/whatsapp/templates';
import type { BookingWithCustomer, BusinessSettings, NotificationQueueRow } from '@/types/db';

export interface QueueSummary { claimed: number; sent: number; retried: number; failed: number; cancelled: number; skipped?: string }
interface Channels { whatsapp: boolean; email: boolean }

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

/**
 * Un aviso de la cola se entrega por TODOS los canales activos que apliquen (WhatsApp y/o correo).
 * Se da por enviado si al menos uno funciona; así un reintento nunca duplica el aviso que ya llegó.
 */
async function processOne(row: NotificationQueueRow, settings: BusinessSettings, now: Date, channels: Channels): Promise<'sent' | 'retried' | 'failed' | 'cancelled'> {
  const cancel = async (reason: string) => { await finish(row.id, { status: 'cancelled', last_error: reason, locked_at: null }); return 'cancelled' as const; };

  const { data } = await adminDb().from('bookings').select('*, customer:customers(*)').eq('id', row.booking_id).maybeSingle();
  const booking = data as BookingWithCustomer | null;
  if (!booking) return cancel('booking_missing');
  if (BOOKING_BOUND.includes(row.kind) && booking.status === 'cancelled') return cancel('booking_cancelled');
  const isReminder = row.kind === 'booking_reminder';
  if (isReminder && (booking.status !== 'confirmed' || new Date(booking.start_at) <= now)) return cancel('reminder_not_applicable');

  const toBarber = row.recipient === 'barber';
  const waTo = toBarber ? settings.barber_phone : booking.customer.phone_e164;
  const emailTo = toBarber ? settings.barber_email : booking.customer.email ?? '';
  const useWa = channels.whatsapp && Boolean(waTo) && (!isReminder || settings.whatsapp_send_reminders) && (!toBarber || settings.whatsapp_notify_barber);
  const useEmail = channels.email && Boolean(emailTo) && (!isReminder || settings.email_send_reminders) && (!toBarber || settings.email_notify_barber);
  if (!useWa && !useEmail) return cancel('no_channel');

  let token: string;
  try { token = decrypt(booking.cancel_token_ciphertext, 'cancel_token'); } catch (e) {
    await log(row, { channel: 'whatsapp', to_phone: waTo || emailTo, template_name: row.kind, status: 'failed', error_code: 'render', error_message: errorMessage(e).slice(0, 300) });
    await finish(row.id, { status: 'failed', last_error: 'No se pudo preparar el mensaje', locked_at: null });
    return 'failed';
  }
  const customerName = `${booking.customer.first_name} ${booking.customer.last_name}`.trim();
  const outcomes: { ok: boolean; retryable: boolean; error: string }[] = [];

  if (useWa) {
    const message = renderMessage(row.kind, {
      shopName: settings.name, customerFirstName: booking.customer.first_name, customerFullName: customerName,
      customerPhoneE164: booking.customer.phone_e164, serviceName: booking.service_name, startAt: booking.start_at,
      timezone: settings.timezone, cancelToken: token,
    });
    const r = await sendTemplate({ to: toWhatsAppId(waTo), ...message });
    await log(row, r.ok
      ? { channel: 'whatsapp', to_phone: waTo, template_name: message.template, status: 'sent', provider_message_id: r.messageId }
      : { channel: 'whatsapp', to_phone: waTo, template_name: message.template, status: 'failed', error_code: r.code, error_message: r.message });
    outcomes.push(r.ok ? { ok: true, retryable: false, error: '' } : { ok: false, retryable: r.retryable, error: `WhatsApp ${r.code}: ${r.message}` });
  }

  if (useEmail) {
    const mail = renderEmail(row.kind, {
      shopName: settings.name, customerName, customerFirstName: booking.customer.first_name,
      customerPhone: formatPhone(booking.customer.phone_e164), serviceName: booking.service_name, startAt: booking.start_at,
      timezone: settings.timezone, shopAddress: settings.address, shopPhone: settings.phone,
      ...(toBarber ? { panelUrl: `${env.appUrl}/admin/calendario` } : { cancelUrl: `${env.appUrl}/cita/${token}`, siteUrl: env.appUrl }),
    });
    const r = await sendEmail({ fromName: settings.name, to: emailTo, ...mail, ...(settings.barber_email && !toBarber ? { replyTo: settings.barber_email } : {}), idempotencyKey: row.id });
    await log(row, r.ok
      ? { channel: 'email', to_phone: emailTo, template_name: `email:${row.kind}`, status: 'sent', provider_message_id: r.id }
      : { channel: 'email', to_phone: emailTo, template_name: `email:${row.kind}`, status: 'failed', error_code: r.code, error_message: r.message });
    outcomes.push(r.ok ? { ok: true, retryable: false, error: '' } : { ok: false, retryable: r.retryable, error: `Correo ${r.code}: ${r.message}` });
  }

  if (outcomes.some((o) => o.ok)) {
    await finish(row.id, { status: 'sent', sent_at: new Date().toISOString(), last_error: null, locked_at: null });
    return 'sent';
  }
  const lastError = outcomes.map((o) => o.error).join(' | ').slice(0, 300);
  if (outcomes.some((o) => o.retryable) && row.attempts < row.max_attempts) {
    await finish(row.id, { status: 'pending', run_at: new Date(now.getTime() + backoffMs(row.attempts)).toISOString(), last_error: lastError, locked_at: null });
    return 'retried';
  }
  await finish(row.id, { status: 'failed', last_error: lastError, locked_at: null });
  return 'failed';
}

/** Procesa la cola: reclama filas con SKIP LOCKED (sin duplicados entre workers) y las envía por los canales activos. */
export async function processNotificationQueue(opts: { limit?: number; now?: Date } = {}): Promise<QueueSummary> {
  const now = opts.now ?? new Date();
  const summary: QueueSummary = { claimed: 0, sent: 0, retried: 0, failed: 0, cancelled: 0 };
  const db = adminDb();

  // Avisos que ya no tienen sentido (p. ej. ningún canal activo) caducan en vez de enviarse tarde.
  await db.from('notification_queue').update({ status: 'cancelled', last_error: 'expired' })
    .eq('status', 'pending').neq('kind', 'booking_reminder').lt('run_at', new Date(now.getTime() - 6 * 3_600_000).toISOString());

  const settings = await loadSettings();
  const channels: Channels = {
    whatsapp: settings.whatsapp_enabled && isWhatsAppConfigured(),
    email: settings.email_enabled && isEmailConfigured(),
  };
  if (!channels.whatsapp && !channels.email) return { ...summary, skipped: 'no_channel_enabled' };
  if (!isEncryptionConfigured()) return { ...summary, skipped: 'encryption_not_configured' };

  const { data, error } = await db.rpc('claim_notifications', { p_limit: opts.limit ?? 10 });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as NotificationQueueRow[];
  summary.claimed = rows.length;
  for (const row of rows) {
    try {
      summary[await processOne(row, settings, now, channels)] += 1;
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
