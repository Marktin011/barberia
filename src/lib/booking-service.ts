import 'server-only';
import { encrypt, pepperedHash, randomToken, sha256Hex } from '@/lib/crypto';
import { isEncryptionConfigured } from '@/lib/env';
import { isSlotBookable } from '@/lib/data/availability';
import { scheduleBookingSideEffects } from '@/lib/jobs';
import { normalizePhone } from '@/lib/phone';
import { allow } from '@/lib/rate-limit';
import { adminDb } from '@/lib/supabase/admin';
import { verifyTurnstile } from '@/lib/turnstile';
import { safeLog } from '@/lib/utils';
import { fieldErrors, publicBookingSchema } from '@/lib/validation';
import type { Booking } from '@/types/db';

export type BookingErrorCode =
  | 'validation' | 'bot' | 'rate_limited' | 'slot_unavailable' | 'service_unavailable' | 'blocked'
  | 'too_many_active_bookings' | 'not_found' | 'token_expired' | 'too_late_to_cancel' | 'not_cancellable' | 'server';

export class BookingError extends Error {
  constructor(public code: BookingErrorCode, message: string, public status = 400, public fields?: Record<string, string>) {
    super(message);
    this.name = 'BookingError';
  }
}

// Códigos lanzados por las funciones SQL → respuesta para el usuario.
const RPC_ERRORS: Record<string, [BookingErrorCode, string, number]> = {
  slot_taken: ['slot_unavailable', 'Ese horario acaba de ocuparse. Elige otro.', 409],
  slot_blocked: ['slot_unavailable', 'Ese horario ya no está disponible. Elige otro.', 409],
  slot_in_past: ['slot_unavailable', 'Esa hora ya ha pasado. Elige otra.', 409],
  service_unavailable: ['service_unavailable', 'Ese servicio ya no está disponible.', 404],
  customer_blocked: ['blocked', 'No podemos completar tu reserva online. Contacta con la barbería.', 403],
  too_many_active_bookings: ['too_many_active_bookings', 'Ya tienes varias citas pendientes. Cancela alguna o contacta con la barbería.', 429],
  invalid_token: ['not_found', 'Este enlace no es válido.', 404],
  booking_not_found: ['not_found', 'No hemos encontrado esa cita.', 404],
  token_expired: ['token_expired', 'Este enlace ha caducado.', 410],
  too_late_to_cancel: ['too_late_to_cancel', 'Ya no se puede cancelar online. Llama a la barbería.', 409],
  booking_not_cancellable: ['not_cancellable', 'Esta cita ya no se puede cancelar.', 409],
  booking_cancelled: ['not_cancellable', 'Esta cita está cancelada.', 409],
};

export function mapRpcError(error: { message: string }): BookingError {
  const hit = RPC_ERRORS[error.message.trim()];
  if (hit) return new BookingError(hit[0], hit[1], hit[2]);
  safeLog('rpc_error', { message: error.message.slice(0, 200) });
  return new BookingError('server', 'No se pudo completar la operación. Inténtalo de nuevo en unos minutos.', 500);
}

function newCancelToken(startAt: string) {
  if (!isEncryptionConfigured()) throw new BookingError('server', 'La reserva online no está configurada todavía.', 503);
  const token = randomToken(32);
  return { token, hash: sha256Hex(token), ciphertext: encrypt(token, 'cancel_token'), expiresAt: startAt };
}

/** Reserva desde la web pública. Todas las comprobaciones se repiten en el servidor; la BD es la última barrera. */
export async function createPublicBooking(raw: unknown, ip: string): Promise<{ booking: Booking; cancelToken: string }> {
  const parsed = publicBookingSchema.safeParse(raw);
  if (!parsed.success) throw new BookingError('validation', 'Revisa los datos del formulario.', 422, fieldErrors(parsed.error));
  const input = parsed.data;

  if (input.website) throw new BookingError('bot', 'No hemos podido completar la reserva.', 400);
  if (!(await verifyTurnstile(input.turnstileToken, ip))) {
    throw new BookingError('bot', 'No hemos podido verificar que eres una persona. Recarga la página e inténtalo de nuevo.', 400);
  }
  const phone = normalizePhone(input.phone);
  if (!phone) throw new BookingError('validation', 'Revisa los datos del formulario.', 422, { phone: 'Introduce un móvil válido (con WhatsApp)' });

  const limited = !(await allow(`book:ip:${pepperedHash(ip)}`, 10, 3600)) || !(await allow(`book:phone:${pepperedHash(phone)}`, 5, 86_400))
    || !(await allow(`book:email:${pepperedHash(input.email)}`, 5, 86_400)); // evita usar la web para llenar de correos el buzón de un tercero
  if (limited) throw new BookingError('rate_limited', 'Demasiados intentos. Inténtalo de nuevo más tarde o llama a la barbería.', 429);

  const startAt = new Date(input.startAt).toISOString();
  if (!(await isSlotBookable(input.serviceId, startAt))) {
    throw new BookingError('slot_unavailable', 'Ese horario ya no está disponible. Elige otro.', 409);
  }

  const t = newCancelToken(startAt);
  const { data, error } = await adminDb().rpc('create_booking', {
    p_service_id: input.serviceId, p_start_at: startAt, p_first_name: input.firstName, p_last_name: input.lastName,
    p_phone: phone, p_notes: input.notes, p_source: 'web', p_token_hash: t.hash, p_token_ciphertext: t.ciphertext,
    p_token_expires_at: t.expiresAt, p_consent: true, p_email: input.email,
  });
  if (error || !data) throw mapRpcError(error ?? { message: 'empty' });

  const booking = data as Booking;
  scheduleBookingSideEffects(booking.id);
  return { booking, cancelToken: t.token };
}

export interface AdminBookingInput {
  serviceId: string; startAt: Date; firstName: string; lastName: string; phoneE164: string; email: string;
  notes: string; notifyCustomer: boolean; adminUserId: string;
}

/** Cita creada por el barbero: puede ir fuera de horario o sobre un bloqueo, pero nunca solapada con otra cita. */
export async function createAdminBooking(input: AdminBookingInput): Promise<Booking> {
  const startAt = input.startAt.toISOString();
  const t = newCancelToken(startAt);
  const { data, error } = await adminDb().rpc('create_booking', {
    p_service_id: input.serviceId, p_start_at: startAt, p_first_name: input.firstName, p_last_name: input.lastName,
    p_phone: input.phoneE164, p_notes: input.notes, p_source: 'admin', p_token_hash: t.hash, p_token_ciphertext: t.ciphertext,
    p_token_expires_at: startAt, p_created_by: input.adminUserId, p_notify_customer: input.notifyCustomer,
    p_notify_barber: false, p_ignore_blocks: true, p_consent: false, p_email: input.email || null,
  });
  if (error || !data) throw mapRpcError(error ?? { message: 'empty' });
  scheduleBookingSideEffects((data as Booking).id);
  return data as Booking;
}

export async function updateAdminBooking(id: string, patch: {
  serviceId?: string; startAt?: Date; status?: 'confirmed' | 'completed' | 'no_show'; notes?: string; internalNotes?: string; notifyCustomer?: boolean;
}): Promise<Booking> {
  const { data, error } = await adminDb().rpc('update_booking', {
    p_booking_id: id, p_service_id: patch.serviceId ?? null, p_start_at: patch.startAt?.toISOString() ?? null,
    p_status: patch.status ?? null, p_notes: patch.notes ?? null, p_internal_notes: patch.internalNotes ?? null,
    p_notify_customer: patch.notifyCustomer ?? false, p_ignore_blocks: true,
  });
  if (error || !data) throw mapRpcError(error ?? { message: 'empty' });
  scheduleBookingSideEffects(id);
  return data as Booking;
}

export async function cancelAdminBooking(id: string, opts: { reason?: string; notifyCustomer: boolean }): Promise<Booking> {
  const { data, error } = await adminDb().rpc('cancel_booking', {
    p_booking_id: id, p_by: 'admin', p_reason: opts.reason ?? null, p_notify_customer: opts.notifyCustomer, p_notify_barber: false,
  });
  if (error || !data) throw mapRpcError(error ?? { message: 'empty' });
  scheduleBookingSideEffects(id);
  return data as Booking;
}

/** Cancelación desde el enlace único del cliente. */
export async function cancelByToken(token: string): Promise<Booking> {
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(token)) throw new BookingError('not_found', 'Este enlace no es válido.', 404);
  const { data, error } = await adminDb().rpc('cancel_booking_by_token', { p_token_hash: sha256Hex(token) });
  if (error || !data) throw mapRpcError(error ?? { message: 'empty' });
  scheduleBookingSideEffects((data as Booking).id);
  return data as Booking;
}

export async function findBookingByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(token)) return null;
  const { data } = await adminDb().from('bookings').select('*, customer:customers(first_name)').eq('cancel_token_hash', sha256Hex(token)).maybeSingle();
  return data as (Booking & { customer: { first_name: string } }) | null;
}
