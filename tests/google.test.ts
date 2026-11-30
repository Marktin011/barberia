import { describe, expect, it, vi } from 'vitest';
import { CalendarApi, GoogleApiError, type GoogleEvent } from '@/lib/google/api';
import { bookingIdFromEventId, bookingToEvent, classifyEvent, eventIdForBooking, eventTimes, fallbackEventId, isBlocking, sameTimes } from '@/lib/google/mapping';
import { syncBackoffMs } from '@/lib/google/sync';
import type { BookingWithCustomer } from '@/types/db';

const bookingId = '3f1d6f0e-8d3b-4c47-9a4a-7f2b1c9d0e11';
const booking = {
  id: bookingId, service_name: 'Corte clásico', service_price_cents: 1500, duration_minutes: 30, notes: 'Sin máquina en los lados',
  start_at: '2026-11-27T16:30:00+00:00', end_at: '2026-11-27T17:00:00+00:00',
  customer: { first_name: 'Marcos', last_name: 'Pérez', phone_e164: '+34612345678' },
} as unknown as BookingWithCustomer;

describe('ID de evento determinista', () => {
  it('es el UUID sin guiones (válido para Google) y se puede invertir', () => {
    const id = eventIdForBooking(bookingId);
    expect(id).toBe('3f1d6f0e8d3b4c479a4a7f2b1c9d0e11');
    expect(id).toMatch(/^[a-v0-9]{5,1024}$/);
    expect(bookingIdFromEventId(id)).toBe(bookingId);
  });
  it('reconoce el ID alternativo de restauración y descarta IDs ajenos', () => {
    expect(bookingIdFromEventId(fallbackEventId(bookingId))).toBe(bookingId);
    expect(bookingIdFromEventId('abc123')).toBeNull();
    expect(bookingIdFromEventId('3f1d6f0e8d3b4c479a4a7f2b1c9d0e11_20261127T163000Z')).toBeNull();
  });
});

describe('reserva → evento', () => {
  const ev = bookingToEvent(booking, { timezone: 'Europe/Madrid', adminUrl: 'https://x.test/admin/calendario' });
  it('incluye servicio, nombre del cliente y hora', () => {
    expect(ev.summary).toBe('Corte clásico · Marcos Pérez');
    expect(ev.start).toEqual({ dateTime: '2026-11-27T16:30:00.000Z', timeZone: 'Europe/Madrid' });
    expect(ev.end?.dateTime).toBe('2026-11-27T17:00:00.000Z');
    expect(ev.description).toContain('Corte clásico');
    expect(ev.description).toContain('Sin máquina en los lados');
  });
  it('lleva la marca de origen para evitar bucles de sincronización', () => {
    expect(ev.extendedProperties?.private).toEqual({ origin: 'barber-booking', barberBookingId: bookingId });
    expect(classifyEvent({ id: 'cualquiera', ...ev } as GoogleEvent)).toEqual({ kind: 'ours', bookingId });
  });
});

describe('clasificación de eventos entrantes', () => {
  it('reconoce los nuestros por ID aunque falte la marca', () => {
    expect(classifyEvent({ id: eventIdForBooking(bookingId) })).toEqual({ kind: 'ours', bookingId });
  });
  it('trata el resto como externos', () => expect(classifyEvent({ id: 'evt_1', summary: 'Dentista' })).toEqual({ kind: 'external' }));
  it('solo bloquean los eventos «ocupado» confirmados o provisionales', () => {
    expect(isBlocking({ id: '1', status: 'confirmed' })).toBe(true);
    expect(isBlocking({ id: '1', status: 'tentative' })).toBe(true);
    expect(isBlocking({ id: '1', status: 'cancelled' })).toBe(false);
    expect(isBlocking({ id: '1', transparency: 'transparent' })).toBe(false);
    expect(isBlocking({ id: '1', eventType: 'birthday' })).toBe(false);
    expect(isBlocking({ id: '1', eventType: 'workingLocation' })).toBe(false);
    expect(isBlocking({ id: '1', attendees: [{ self: true, responseStatus: 'declined' }] })).toBe(false);
  });
});

describe('horas de eventos', () => {
  it('lee eventos con hora', () => {
    const t = eventTimes({ id: '1', start: { dateTime: '2026-11-27T10:00:00+01:00' }, end: { dateTime: '2026-11-27T11:00:00+01:00' } }, 'Europe/Madrid');
    expect(t?.start.toISOString()).toBe('2026-11-27T09:00:00.000Z');
    expect(t?.allDay).toBe(false);
  });
  it('interpreta los eventos de día completo en la zona del negocio (fin exclusivo)', () => {
    const t = eventTimes({ id: '1', start: { date: '2026-12-24' }, end: { date: '2026-12-26' } }, 'Europe/Madrid');
    expect(t?.allDay).toBe(true);
    expect(t?.start.toISOString()).toBe('2026-12-23T23:00:00.000Z');
    expect(t?.end.toISOString()).toBe('2026-12-25T23:00:00.000Z'); // cubre 24 y 25
  });
  it('descarta eventos sin duración (violarían la restricción de BD)', () => {
    expect(eventTimes({ id: '1', start: { dateTime: '2026-11-27T10:00:00Z' }, end: { dateTime: '2026-11-27T10:00:00Z' } }, 'Europe/Madrid')).toBeNull();
    expect(eventTimes({ id: '1' }, 'Europe/Madrid')).toBeNull();
  });
  it('detecta si un evento nuestro fue movido en Google', () => {
    const same: GoogleEvent = { id: 'x', start: { dateTime: '2026-11-27T17:30:00+01:00' }, end: { dateTime: '2026-11-27T18:00:00+01:00' } };
    const moved: GoogleEvent = { id: 'x', start: { dateTime: '2026-11-27T18:30:00+01:00' }, end: { dateTime: '2026-11-27T19:00:00+01:00' } };
    expect(sameTimes(same, booking)).toBe(true);
    expect(sameTimes(moved, booking)).toBe(false);
  });
});

describe('CalendarApi', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const make = (fetchMock: ReturnType<typeof vi.fn>, token = vi.fn().mockResolvedValue('tok')) =>
    ({ api: new CalendarApi('primary', token, fetchMock as unknown as typeof fetch), token });

  it('crea eventos sin enviar invitaciones y con el token de acceso', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ id: 'abc', etag: '"1"' }));
    const { api } = make(fetchMock);
    expect((await api.insert({ id: 'abc', summary: 'x' })).etag).toBe('"1"');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=none');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer tok');
  });
  it('si el token caduca (401) lo refresca y reintenta una vez', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ error: { message: 'Invalid Credentials' } }, 401)).mockResolvedValueOnce(json({ id: 'abc' }));
    const { api, token } = make(fetchMock);
    await api.get('abc');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(token.mock.calls.map((c) => c[0])).toEqual([false, true]);
  });
  it('borrar un evento que ya no existe se considera hecho (idempotente)', async () => {
    const { api } = make(vi.fn().mockResolvedValue(json({ error: { message: 'Not Found' } }, 404)));
    await expect(api.remove('x')).resolves.toBeUndefined();
    const { api: api2 } = make(vi.fn().mockResolvedValue(json({ error: { message: 'Gone' } }, 410)));
    await expect(api2.remove('x')).resolves.toBeUndefined();
  });
  it('un 409 al crear se propaga con su código para poder actualizar el evento existente', async () => {
    const { api } = make(vi.fn().mockResolvedValue(json({ error: { message: 'identifier already exists', errors: [{ reason: 'duplicate' }] } }, 409)));
    await expect(api.insert({ id: 'x' })).rejects.toMatchObject({ status: 409, reason: 'duplicate' });
  });
  it('la sincronización incremental usa syncToken y un 410 se distingue para hacer sincronización completa', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ error: { message: 'Sync token is no longer valid' } }, 410));
    const { api } = make(fetchMock);
    await expect(api.list({ syncToken: 'TOKEN', singleEvents: 'true' })).rejects.toMatchObject({ status: 410 });
    expect(fetchMock.mock.calls[0]![0]).toContain('syncToken=TOKEN');
  });
  it('reintenta (retryable) errores de cuota y de servidor, no los permanentes', () => {
    expect(new GoogleApiError(429, '', '').retryable).toBe(true);
    expect(new GoogleApiError(503, '', '').retryable).toBe(true);
    expect(new GoogleApiError(403, 'rateLimitExceeded', '').retryable).toBe(true);
    expect(new GoogleApiError(403, 'forbidden', '').retryable).toBe(false);
    expect(new GoogleApiError(400, 'invalid', '').retryable).toBe(false);
  });
  it('espera creciente con tope de una hora', () => {
    expect([0, 1, 2, 5, 10].map(syncBackoffMs)).toEqual([30_000, 60_000, 120_000, 960_000, 3_600_000]);
  });
});
