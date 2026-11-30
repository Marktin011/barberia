import { randomBytes } from 'node:crypto';
import { formatPhone } from '@/lib/phone';
import { localInstant } from '@/lib/time';
import { formatDuration, formatMoney } from '@/lib/utils';
import type { BookingWithCustomer } from '@/types/db';
import type { GoogleEvent, GoogleEventInput } from './api';

export const ORIGIN = 'barber-booking';

/**
 * ID de evento determinista = ID de la reserva sin guiones (32 hex, válido para Google: a-v y 0-9).
 * Gracias a esto, reintentar un "crear" nunca duplica el evento (Google responde 409 y se pasa a "actualizar").
 */
export const eventIdForBooking = (bookingId: string) => bookingId.replace(/-/g, '').toLowerCase();
export const fallbackEventId = (bookingId: string) => `${eventIdForBooking(bookingId)}r${randomBytes(3).toString('hex')}`;

export function bookingIdFromEventId(eventId: string): string | null {
  const m = /^([0-9a-f]{32})(?:r[0-9a-f]{6})?$/.exec(eventId);
  if (!m) return null;
  const h = m[1]!;
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export type EventBody = Omit<GoogleEventInput, 'id'>;

export function bookingToEvent(b: BookingWithCustomer, ctx: { timezone: string; adminUrl: string }): EventBody {
  const name = `${b.customer.first_name} ${b.customer.last_name}`.trim();
  const lines = [
    `Cliente: ${name}`,
    `Teléfono: ${formatPhone(b.customer.phone_e164)}`,
    `Servicio: ${b.service_name} (${formatDuration(b.duration_minutes)}, ${formatMoney(b.service_price_cents)})`,
  ];
  if (b.notes) lines.push(`Notas del cliente: ${b.notes}`);
  lines.push('', `Gestiona la cita desde el panel: ${ctx.adminUrl}`, 'Los cambios hechos en este evento no modifican la reserva.');
  return {
    status: 'confirmed',
    summary: `${b.service_name} · ${name}`,
    description: lines.join('\n'),
    start: { dateTime: new Date(b.start_at).toISOString(), timeZone: ctx.timezone },
    end: { dateTime: new Date(b.end_at).toISOString(), timeZone: ctx.timezone },
    transparency: 'opaque',
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] },
    // Marca de origen: permite distinguir nuestros eventos de los del barbero y evitar bucles de sincronización.
    extendedProperties: { private: { origin: ORIGIN, barberBookingId: b.id } },
  };
}

/** ¿Es un evento creado por esta app? (por marca privada o por el formato de ID) */
export function classifyEvent(ev: GoogleEvent): { kind: 'ours'; bookingId: string } | { kind: 'external' } {
  const priv = ev.extendedProperties?.private;
  if (priv?.origin === ORIGIN && priv.barberBookingId) return { kind: 'ours', bookingId: priv.barberBookingId };
  const fromId = bookingIdFromEventId(ev.id);
  return fromId ? { kind: 'ours', bookingId: fromId } : { kind: 'external' };
}

/** ¿Debe un evento ajeno bloquear la agenda? Los «libres», rechazados, cumpleaños y ubicaciones de trabajo no bloquean. */
export function isBlocking(ev: GoogleEvent): boolean {
  if (ev.status === 'cancelled') return false;
  if (ev.transparency === 'transparent') return false;
  if (ev.eventType === 'workingLocation' || ev.eventType === 'birthday') return false;
  if (ev.attendees?.some((a) => a.self && a.responseStatus === 'declined')) return false;
  return true;
}

export function eventTimes(ev: GoogleEvent, tz: string): { start: Date; end: Date; allDay: boolean } | null {
  if (ev.start?.dateTime && ev.end?.dateTime) {
    const start = new Date(ev.start.dateTime);
    const end = new Date(ev.end.dateTime);
    return Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start ? null : { start, end, allDay: false };
  }
  if (ev.start?.date && ev.end?.date) {
    // Día completo: la fecha final es exclusiva y se interpreta en la zona horaria del negocio.
    const start = localInstant(ev.start.date, 0, tz);
    const end = localInstant(ev.end.date, 0, tz);
    return start.isValid && end.isValid && end > start ? { start: start.toJSDate(), end: end.toJSDate(), allDay: true } : null;
  }
  return null;
}

export function sameTimes(ev: GoogleEvent, b: { start_at: string; end_at: string }): boolean {
  const s = Date.parse(ev.start?.dateTime ?? '');
  const e = Date.parse(ev.end?.dateTime ?? '');
  return s === Date.parse(b.start_at) && e === Date.parse(b.end_at);
}
