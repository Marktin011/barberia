'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { fail, guard, ok, type ActionResult } from '@/lib/action-result';
import { adminBookingSchema, blockSchema, bookingUpdateSchema, businessSchema, emailSettingsSchema, hoursSchema, rulesSchema, serviceSchema, whatsappSchema } from '@/lib/admin-schemas';
import { requireAdmin } from '@/lib/auth';
import { cancelAdminBooking, createAdminBooking, updateAdminBooking } from '@/lib/booking-service';
import { loadSettings } from '@/lib/data/shop';
import { isEmailConfigured, isWhatsAppConfigured } from '@/lib/env';
import { sendEmail } from '@/lib/email/client';
import { disconnectGoogle } from '@/lib/google/connection';
import { retryCalendarSync, syncDueBookings, syncInbound } from '@/lib/google/sync';
import { requeueNotification } from '@/lib/notifications/queue';
import { normalizePhone, toWhatsAppId } from '@/lib/phone';
import { adminDb } from '@/lib/supabase/admin';
import { localInstant, parseLocal } from '@/lib/time';
import { fieldErrors } from '@/lib/validation';
import { checkConnection, sendTemplate } from '@/lib/whatsapp/client';

const touch = () => revalidatePath('/admin', 'layout');
const flat = (error: z.ZodError) => fail('Revisa los datos del formulario.', fieldErrors(error));

/* ───────────── Citas ───────────── */

export async function createBookingAction(input: unknown): Promise<ActionResult> {
  const { user } = await requireAdmin();
  return guard('admin_create_booking', async () => {
    const p = adminBookingSchema.safeParse(input);
    if (!p.success) return flat(p.error);
    const phone = normalizePhone(p.data.phone);
    if (!phone) return fail('Revisa los datos del formulario.', { phone: 'Teléfono móvil no válido' });
    const settings = await loadSettings();
    const start = parseLocal(p.data.date, p.data.time, settings.timezone);
    if (!start) return fail('Fecha u hora no válidas.');
    await createAdminBooking({
      serviceId: p.data.serviceId, startAt: start, firstName: p.data.firstName, lastName: p.data.lastName,
      phoneE164: phone, email: p.data.email, notes: p.data.notes, notifyCustomer: p.data.notifyCustomer, adminUserId: user.id,
    });
    touch();
    return ok('Cita creada');
  });
}

export async function updateBookingAction(input: unknown): Promise<ActionResult> {
  await requireAdmin();
  return guard('admin_update_booking', async () => {
    const p = bookingUpdateSchema.safeParse(input);
    if (!p.success) return flat(p.error);
    const d = p.data;
    let startAt: Date | undefined;
    if (d.date || d.time) {
      if (!d.date || !d.time) return fail('Indica fecha y hora.');
      const parsed = parseLocal(d.date, d.time, (await loadSettings()).timezone);
      if (!parsed) return fail('Fecha u hora no válidas.');
      startAt = parsed;
    }
    await updateAdminBooking(d.id, {
      ...(d.serviceId ? { serviceId: d.serviceId } : {}), ...(startAt ? { startAt } : {}), ...(d.status ? { status: d.status } : {}),
      ...(d.notes !== undefined ? { notes: d.notes } : {}), ...(d.internalNotes !== undefined ? { internalNotes: d.internalNotes } : {}),
      notifyCustomer: d.notifyCustomer ?? false,
    });
    touch();
    return ok('Cita actualizada');
  });
}

export async function cancelBookingAction(input: unknown): Promise<ActionResult> {
  await requireAdmin();
  return guard('admin_cancel_booking', async () => {
    const p = z.object({ id: z.uuid(), reason: z.string().trim().max(300).default(''), notifyCustomer: z.boolean() }).safeParse(input);
    if (!p.success) return flat(p.error);
    await cancelAdminBooking(p.data.id, { reason: p.data.reason, notifyCustomer: p.data.notifyCustomer });
    touch();
    return ok('Cita cancelada y horario liberado');
  });
}

export async function retryCalendarSyncAction(id: string): Promise<ActionResult> {
  await requireAdmin();
  return guard('admin_retry_sync', async () => {
    const result = await retryCalendarSync(z.uuid().parse(id));
    touch();
    return result === 'synced' ? ok('Sincronizada con Google Calendar')
      : result === 'skipped' ? fail('Google Calendar no está conectado.') : fail('No se pudo sincronizar todavía. Se reintentará automáticamente.');
  });
}

/* ───────────── Bloqueos, descansos y vacaciones ───────────── */

const KIND_TITLES = { break: 'Descanso', vacation: 'Vacaciones', blocked: 'No disponible' } as const;

export async function createBlockAction(input: unknown): Promise<ActionResult> {
  const { sb } = await requireAdmin();
  return guard('admin_create_block', async () => {
    const p = blockSchema.safeParse(input);
    if (!p.success) return flat(p.error);
    const d = p.data;
    const tz = (await loadSettings()).timezone;
    let start: Date | null;
    let end: Date | null;
    if (d.allDay) {
      start = localInstant(d.startDate, 0, tz).toJSDate();
      end = localInstant(d.endDate, 1440, tz).toJSDate();
    } else {
      if (!d.startTime || !d.endTime) return fail('Indica la hora de inicio y de fin.');
      start = parseLocal(d.startDate, d.startTime, tz);
      end = parseLocal(d.endDate, d.endTime, tz);
    }
    if (!start || !end || end <= start) return fail('El final debe ser posterior al inicio.');

    const { error } = await sb.from('availability_blocks').insert({
      kind: d.kind, title: d.title || KIND_TITLES[d.kind], note: d.note, start_at: start.toISOString(), end_at: end.toISOString(),
    });
    if (error) throw new Error(error.message);
    const { count } = await sb.from('bookings').select('id', { count: 'exact', head: true })
      .neq('status', 'cancelled').lt('start_at', end.toISOString()).gt('end_at', start.toISOString());
    touch();
    return ok('Bloqueo creado', count ? `Atención: hay ${count} cita${count > 1 ? 's' : ''} en ese periodo. No se han cancelado.` : undefined);
  });
}

export async function deleteBlockAction(id: string): Promise<ActionResult> {
  const { sb } = await requireAdmin();
  return guard('admin_delete_block', async () => {
    const { error } = await sb.from('availability_blocks').delete().eq('id', z.uuid().parse(id));
    if (error) throw new Error(error.message);
    touch();
    return ok('Bloqueo eliminado');
  });
}

/* ───────────── Servicios ───────────── */

export async function saveServiceAction(input: unknown): Promise<ActionResult> {
  const { sb } = await requireAdmin();
  return guard('admin_save_service', async () => {
    const p = serviceSchema.safeParse(input);
    if (!p.success) return flat(p.error);
    const { id, price, durationMinutes, isActive, sortOrder, ...rest } = p.data;
    const row = { ...rest, duration_minutes: durationMinutes, price_cents: Math.round(price * 100), is_active: isActive, sort_order: sortOrder };
    const { error } = id ? await sb.from('services').update(row).eq('id', id) : await sb.from('services').insert(row);
    if (error) throw new Error(error.message);
    touch();
    return ok(id ? 'Servicio actualizado' : 'Servicio creado');
  });
}

export async function toggleServiceAction(id: string, isActive: boolean): Promise<ActionResult> {
  const { sb } = await requireAdmin();
  return guard('admin_toggle_service', async () => {
    const { error } = await sb.from('services').update({ is_active: isActive }).eq('id', z.uuid().parse(id));
    if (error) throw new Error(error.message);
    touch();
    return ok(isActive ? 'Servicio visible en la web' : 'Servicio archivado');
  });
}

/* ───────────── Configuración ───────────── */

const entries = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));

export async function saveBusinessAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { sb } = await requireAdmin();
  return guard('admin_save_business', async () => {
    const p = businessSchema.safeParse(entries(formData));
    if (!p.success) return flat(p.error);
    const { error } = await sb.from('business_settings').update(p.data).eq('id', 1);
    if (error) throw new Error(error.message);
    touch();
    return ok('Datos del negocio guardados');
  });
}

export async function saveRulesAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { sb } = await requireAdmin();
  return guard('admin_save_rules', async () => {
    const p = rulesSchema.safeParse(entries(formData));
    if (!p.success) return flat(p.error);
    const { min_notice_hours, ...rest } = p.data;
    const { error } = await sb.from('business_settings').update({ ...rest, min_notice_minutes: Math.round(min_notice_hours * 60) }).eq('id', 1);
    if (error) throw new Error(error.message);
    touch();
    return ok('Reglas de reserva guardadas');
  });
}

export async function saveHoursAction(input: unknown): Promise<ActionResult> {
  await requireAdmin();
  return guard('admin_save_hours', async () => {
    const p = hoursSchema.safeParse(input);
    if (!p.success) return fail(p.error.issues[0]?.message ?? 'Horario no válido.');
    const sorted = [...p.data].sort((a, b) => a.weekday - b.weekday || a.opens_min - b.opens_min);
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1]!, b = sorted[i]!;
      if (a.weekday === b.weekday && b.opens_min < a.closes_min) return fail('Los tramos de un mismo día no pueden solaparse.');
    }
    const { error } = await adminDb().rpc('replace_business_hours', { p_hours: sorted });
    if (error) throw new Error(error.message);
    touch();
    return ok('Horario guardado');
  });
}

export async function saveWhatsAppAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { sb } = await requireAdmin();
  return guard('admin_save_whatsapp', async () => {
    const raw = {
      whatsapp_enabled: formData.get('whatsapp_enabled') === 'on',
      whatsapp_notify_barber: formData.get('whatsapp_notify_barber') === 'on',
      whatsapp_send_reminders: formData.get('whatsapp_send_reminders') === 'on',
      barber_phone: String(formData.get('barber_phone') ?? ''),
    };
    const p = whatsappSchema.safeParse(raw);
    if (!p.success) return flat(p.error);
    let barberPhone = '';
    if (p.data.barber_phone) {
      const n = normalizePhone(p.data.barber_phone);
      if (!n) return fail('Revisa los datos del formulario.', { barber_phone: 'Teléfono móvil no válido' });
      barberPhone = n;
    }
    const { error } = await sb.from('business_settings').update({ ...p.data, barber_phone: barberPhone }).eq('id', 1);
    if (error) throw new Error(error.message);
    touch();
    const warning = p.data.whatsapp_enabled && !isWhatsAppConfigured()
      ? 'Faltan las credenciales de WhatsApp en las variables de entorno: los mensajes quedarán en cola hasta que las añadas.' : undefined;
    return ok('Ajustes de WhatsApp guardados', warning);
  });
}

/** Comprueba credenciales y envía la plantilla «hello_world» (preaprobada por Meta) al número del barbero. */
export async function testWhatsAppAction(): Promise<ActionResult> {
  await requireAdmin();
  return guard('admin_test_whatsapp', async () => {
    if (!isWhatsAppConfigured()) return fail('Faltan WHATSAPP_ACCESS_TOKEN y/o WHATSAPP_PHONE_NUMBER_ID en las variables de entorno.');
    const status = await checkConnection();
    if (!status.ok) return fail(`Meta rechazó las credenciales: ${status.message}`);
    const settings = await loadSettings();
    if (!settings.barber_phone) return ok(`Conexión correcta con ${status.phone || 'el número emisor'}. Añade el móvil del barbero para enviar una prueba.`);
    const sent = await sendTemplate({ to: toWhatsAppId(settings.barber_phone), template: 'hello_world', language: 'en_US', body: [] });
    await adminDb().from('notification_logs').insert({
      kind: 'test', recipient: 'barber', to_phone: settings.barber_phone, template_name: 'hello_world',
      status: sent.ok ? 'sent' : 'failed', provider_message_id: sent.ok ? sent.messageId : null,
      error_code: sent.ok ? null : sent.code, error_message: sent.ok ? null : sent.message,
    });
    touch();
    return sent.ok ? ok(`Conexión correcta (${status.name || status.phone}). Mensaje de prueba enviado.`) : fail(`Conexión correcta, pero el envío falló: ${sent.message}`);
  });
}

export async function saveEmailAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { sb } = await requireAdmin();
  return guard('admin_save_email', async () => {
    const p = emailSettingsSchema.safeParse({
      email_enabled: formData.get('email_enabled') === 'on',
      email_send_reminders: formData.get('email_send_reminders') === 'on',
      email_notify_barber: formData.get('email_notify_barber') === 'on',
      barber_email: String(formData.get('barber_email') ?? ''),
    });
    if (!p.success) return flat(p.error);
    const { error } = await sb.from('business_settings').update(p.data).eq('id', 1);
    if (error) throw new Error(error.message);
    touch();
    return ok('Ajustes de correo guardados', p.data.email_enabled && !isEmailConfigured()
      ? 'Falta configurar el envío (SMTP_* para Gmail o RESEND_API_KEY): los correos no saldrán hasta que lo añadas.' : undefined);
  });
}

/** Envía un correo de prueba a la dirección del barbero para validar la clave de Resend y el remitente. */
export async function testEmailAction(): Promise<ActionResult> {
  await requireAdmin();
  return guard('admin_test_email', async () => {
    if (!isEmailConfigured()) return fail('Falta configurar el envío de correo en las variables de entorno (SMTP_* para Gmail, o RESEND_API_KEY).');
    const settings = await loadSettings();
    if (!settings.barber_email) return fail('Escribe y guarda primero tu correo (el que recibirá los avisos).');
    const sent = await sendEmail({
      fromName: settings.name, to: settings.barber_email, subject: `Prueba de correo · ${settings.name}`,
      text: 'Si lees esto, el envío de correos de Barber Booking funciona.',
      html: '<p style="font-family:Helvetica,Arial,sans-serif;font-size:16px">Si lees esto, el envío de correos de <strong>Barber Booking</strong> funciona.</p>',
    });
    await adminDb().from('notification_logs').insert({
      kind: 'test', recipient: 'barber', channel: 'email', to_phone: settings.barber_email, template_name: 'email:test',
      status: sent.ok ? 'sent' : 'failed', provider_message_id: sent.ok ? sent.id : null,
      error_code: sent.ok ? null : sent.code, error_message: sent.ok ? null : sent.message,
    });
    touch();
    return sent.ok ? ok(`Correo de prueba enviado a ${settings.barber_email}. Revisa la bandeja (y el spam).`) : fail(`No se pudo enviar: ${sent.message}`);
  });
}

export async function retryNotificationAction(id: string): Promise<ActionResult> {
  await requireAdmin();
  return guard('admin_retry_notification', async () => {
    await requeueNotification(z.uuid().parse(id));
    touch();
    return ok('Mensaje en cola para reintentar');
  });
}

/* ───────────── Google Calendar ───────────── */

export async function disconnectGoogleAction(): Promise<ActionResult> {
  await requireAdmin();
  return guard('admin_disconnect_google', async () => {
    await disconnectGoogle();
    touch();
    return ok('Google Calendar desconectado');
  });
}

export async function resyncGoogleAction(): Promise<ActionResult> {
  await requireAdmin();
  return guard('admin_resync_google', async () => {
    const result = await syncInbound({ forceFull: true });
    await syncDueBookings(50);
    touch();
    if (result.error) return fail(`No se pudo sincronizar: ${result.error}`);
    return result.mode === 'busy' ? ok('Ya hay una sincronización en curso.') : ok('Sincronización completada');
  });
}

/* ───────────── Clientes ───────────── */

export async function setCustomerBlockedAction(id: string, blocked: boolean): Promise<ActionResult> {
  const { sb } = await requireAdmin();
  return guard('admin_block_customer', async () => {
    const { error } = await sb.from('customers').update({ is_blocked: blocked }).eq('id', z.uuid().parse(id));
    if (error) throw new Error(error.message);
    touch();
    return ok(blocked ? 'Cliente bloqueado para reservas online' : 'Cliente desbloqueado');
  });
}

export async function saveCustomerAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { sb } = await requireAdmin();
  return guard('admin_save_customer', async () => {
    const p = z.object({
      id: z.uuid(), first_name: z.string().trim().min(1, 'Obligatorio').max(60),
      last_name: z.string().trim().max(80), notes: z.string().trim().max(1000),
    }).safeParse(entries(formData));
    if (!p.success) return flat(p.error);
    const { id, ...row } = p.data;
    const { error } = await sb.from('customers').update(row).eq('id', id);
    if (error) throw new Error(error.message);
    touch();
    return ok('Cliente actualizado');
  });
}
