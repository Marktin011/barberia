import { describe, expect, it } from 'vitest';
import { adminBookingSchema, blockSchema, businessSchema, hoursSchema, rulesSchema, serviceSchema } from '@/lib/admin-schemas';
import { fieldErrors, publicBookingSchema } from '@/lib/validation';

const valid = {
  serviceId: '3f1d6f0e-8d3b-4c47-9a4a-7f2b1c9d0e11', startAt: '2026-11-27T16:30:00.000Z', firstName: 'Marcos', lastName: 'Pérez García',
  phone: '612 345 678', email: 'Marcos@Correo.com ', consent: true,
};

describe('formulario público de reserva', () => {
  it('acepta datos válidos (con acentos y apóstrofos) y aplica valores por defecto', () => {
    const r = publicBookingSchema.safeParse({ ...valid, firstName: "María-José", lastName: "O'Brien" });
    expect(r.success).toBe(true);
    expect(r.success && r.data.notes).toBe('');
  });
  it('el correo es obligatorio, se normaliza (minúsculas, sin espacios) y se valida', () => {
    const r = publicBookingSchema.safeParse(valid);
    expect(r.success && r.data.email).toBe('marcos@correo.com');
    for (const bad of ['', 'sin-arroba', 'a@b', 'a b@c.com']) expect(publicBookingSchema.safeParse({ ...valid, email: bad }).success).toBe(false);
  });
  it('exige consentimiento y rechaza servicio o fecha mal formados', () => {
    const r = publicBookingSchema.safeParse({ ...valid, consent: false, serviceId: 'x', startAt: 'mañana' });
    expect(r.success).toBe(false);
    if (!r.success) expect(Object.keys(fieldErrors(r.error)).sort()).toEqual(['consent', 'serviceId', 'startAt']);
  });
  it('bloquea nombres con URLs, números o código (anti-spam)', () => {
    for (const bad of ['http://spam.com', 'Juan123', '<script>', '']) {
      expect(publicBookingSchema.safeParse({ ...valid, firstName: bad }).success).toBe(false);
    }
  });
  it('el señuelo (honeypot) debe llegar vacío para considerarse válido', () => {
    expect(publicBookingSchema.safeParse({ ...valid, website: '' }).success).toBe(true);
    expect(publicBookingSchema.safeParse({ ...valid, website: 'http://bot' }).success).toBe(false);
  });
  it('limita la longitud de los campos', () => {
    expect(publicBookingSchema.safeParse({ ...valid, firstName: 'A'.repeat(61) }).success).toBe(false);
    expect(publicBookingSchema.safeParse({ ...valid, notes: 'x'.repeat(301) }).success).toBe(false);
  });
});

describe('formularios del panel', () => {
  it('cita manual: apellidos opcionales, hora HH:mm y fecha real', () => {
    const base = { firstName: 'Ana', lastName: '', phone: '600123456', serviceId: valid.serviceId, date: '2026-12-01', time: '10:30', notes: '', notifyCustomer: true };
    expect(adminBookingSchema.safeParse(base).success).toBe(true);
    expect(adminBookingSchema.safeParse({ ...base, time: '25:00' }).success).toBe(false);
    expect(adminBookingSchema.safeParse({ ...base, date: '2026-02-30' }).success).toBe(false);
  });
  it('servicio: convierte precio y duración desde texto y valida rangos', () => {
    const r = serviceSchema.safeParse({ name: 'Afeitado', durationMinutes: '45', price: '18.5', sortOrder: '10', isActive: true });
    expect(r.success && r.data).toMatchObject({ durationMinutes: 45, price: 18.5, sortOrder: 10 });
    expect(serviceSchema.safeParse({ name: 'x', durationMinutes: '2', price: '10' }).success).toBe(false);
    expect(serviceSchema.safeParse({ name: 'x', durationMinutes: '30', price: '-1' }).success).toBe(false);
  });
  it('horario: cierre posterior a apertura', () => {
    expect(hoursSchema.safeParse([{ weekday: 1, opens_min: 570, closes_min: 840 }]).success).toBe(true);
    expect(hoursSchema.safeParse([{ weekday: 1, opens_min: 840, closes_min: 570 }]).success).toBe(false);
    expect(hoursSchema.safeParse([{ weekday: 8, opens_min: 0, closes_min: 60 }]).success).toBe(false);
  });
  it('bloqueos, negocio y reglas', () => {
    expect(blockSchema.safeParse({ kind: 'vacation', allDay: true, startDate: '2026-08-01', endDate: '2026-08-15' }).success).toBe(true);
    expect(blockSchema.safeParse({ kind: 'party', allDay: true, startDate: '2026-08-01', endDate: '2026-08-15' }).success).toBe(false);
    expect(businessSchema.safeParse({ name: 'X', tagline: '', description: '', address: '', phone: '', instagram: '', logo_url: 'javascript:alert(1)', privacy_url: '', timezone: 'Europe/Madrid' }).success).toBe(false);
    expect(businessSchema.safeParse({ name: 'X', tagline: '', description: '', address: '', phone: '', instagram: '', logo_url: 'https://a.test/l.png', privacy_url: '/privacidad', timezone: 'Mars/Base' }).success).toBe(false);
    expect(rulesSchema.safeParse({ slot_interval_minutes: '15', min_notice_hours: '1', max_advance_days: '60', cancel_notice_hours: '2', max_active_bookings: '3' }).success).toBe(true);
    expect(rulesSchema.safeParse({ slot_interval_minutes: '7', min_notice_hours: '1', max_advance_days: '60', cancel_notice_hours: '2', max_active_bookings: '3' }).success).toBe(false);
  });
});
