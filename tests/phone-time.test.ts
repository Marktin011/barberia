import { describe, expect, it } from 'vitest';
import { normalizePhone, toWhatsAppId } from '@/lib/phone';
import { addDays, formatLongDate, formatTime, isISODate, isoWeekday, localInstant, parseLocal, todayIn } from '@/lib/time';
import { hhmmToMinutes, minutesToHHMM } from '@/lib/utils';

describe('teléfono', () => {
  it('normaliza móviles españoles a E.164', () => {
    expect(normalizePhone('612 345 678')).toBe('+34612345678');
    expect(normalizePhone('+34 612-345-678')).toBe('+34612345678');
    expect(normalizePhone('0034612345678')).toBe('+34612345678');
  });
  it('acepta móviles internacionales', () => {
    expect(normalizePhone('+44 7911 123456')).toBe('+447911123456');
  });
  it('rechaza números no válidos o fijos', () => {
    expect(normalizePhone('abc')).toBeNull();
    expect(normalizePhone('12345')).toBeNull();
    expect(normalizePhone('912 345 678')).toBeNull(); // fijo de Madrid: no recibe WhatsApp
  });
  it('formato de WhatsApp sin +', () => expect(toWhatsAppId('+34612345678')).toBe('34612345678'));
});

describe('tiempo', () => {
  it('convierte hora local a UTC con el desfase del día', () => {
    expect(parseLocal('2026-07-15', '10:00', 'Europe/Madrid')?.toISOString()).toBe('2026-07-15T08:00:00.000Z');
    expect(parseLocal('2026-12-15', '10:00', 'Europe/Madrid')?.toISOString()).toBe('2026-12-15T09:00:00.000Z');
    expect(parseLocal('2026-12-15', '25:00', 'Europe/Madrid')).toBeNull();
    expect(parseLocal('no-fecha', '10:00', 'Europe/Madrid')).toBeNull();
  });
  it('1440 minutos = medianoche del día siguiente (también en cambio de hora)', () => {
    expect(localInstant('2026-10-25', 1440, 'Europe/Madrid').toISO()).toContain('2026-10-26T00:00:00');
  });
  it('calcula el día local cerca de medianoche', () => {
    expect(todayIn('Europe/Madrid', new Date('2026-11-23T23:30:00Z'))).toBe('2026-11-24');
    expect(todayIn('Europe/Madrid', new Date('2026-11-23T22:30:00Z'))).toBe('2026-11-23');
  });
  it('días de la semana ISO y suma de días', () => {
    expect(isoWeekday('2026-11-23')).toBe(1);
    expect(isoWeekday('2026-11-29')).toBe(7);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(isISODate('2026-02-30')).toBe(false);
  });
  it('formatea en español', () => {
    expect(formatLongDate('2026-11-27T16:30:00Z', 'Europe/Madrid')).toBe('viernes 27 de noviembre');
    expect(formatTime('2026-11-27T16:30:00Z', 'Europe/Madrid')).toBe('17:30');
  });
  it('conversión HH:mm ↔ minutos', () => {
    expect(hhmmToMinutes('09:30')).toBe(570);
    expect(hhmmToMinutes('24:00')).toBe(1440);
    expect(hhmmToMinutes('9:75')).toBeNull();
    expect(minutesToHHMM(570)).toBe('09:30');
  });
});
