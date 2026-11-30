import { describe, expect, it } from 'vitest';
import { computeSlots, type BusinessHour, type SlotOptions } from '@/lib/availability';
import { localInstant } from '@/lib/time';

const TZ = 'Europe/Madrid';
const hours: BusinessHour[] = [
  ...[1, 2, 3, 4, 5].flatMap((weekday) => [
    { weekday, opens_min: 570, closes_min: 840 },
    { weekday, opens_min: 960, closes_min: 1230 },
  ]),
  { weekday: 6, opens_min: 570, closes_min: 840 },
];
// Lunes 23-nov-2026, 08:00 hora de Madrid (CET = UTC+1)
const now = new Date('2026-11-23T07:00:00Z');

const base = (over: Partial<SlotOptions> = {}): SlotOptions => ({
  date: '2026-11-24', tz: TZ, now, durationMin: 30, slotIntervalMin: 15, minNoticeMin: 60,
  maxAdvanceDays: 60, hours, busy: [], ...over,
});
const local = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });

describe('computeSlots', () => {
  it('genera huecos dentro del horario y respeta el descanso de mediodía (horario partido)', () => {
    const slots = computeSlots(base());
    expect(slots).toHaveLength(34);
    expect(local(slots[0]!)).toBe('09:30');
    expect(slots.some((s) => ['14:00', '14:30', '15:00', '15:30'].includes(local(s)))).toBe(false);
    expect(local(slots[slots.length - 1]!)).toBe('20:00'); // 20:00–20:30, cierra a las 20:30
  });

  it('no ofrece un hueco si el servicio no cabe antes del cierre del tramo', () => {
    const slots = computeSlots(base({ durationMin: 60 })).map(local);
    expect(slots).toContain('13:00');
    expect(slots).not.toContain('13:15');
    expect(slots).toContain('19:30');
    expect(slots).not.toContain('19:45');
  });

  it('excluye solapamientos pero permite citas contiguas', () => {
    const busy = [{ start: localInstant('2026-11-24', 600, TZ).toMillis(), end: localInstant('2026-11-24', 630, TZ).toMillis() }];
    const slots = computeSlots(base({ busy })).map(local);
    expect(slots).toContain('09:30');     // termina justo a las 10:00
    expect(slots).not.toContain('09:45'); // solapa
    expect(slots).not.toContain('10:00');
    expect(slots).not.toContain('10:15');
    expect(slots).toContain('10:30');     // empieza justo al terminar
  });

  it('aplica el aviso mínimo', () => {
    const today = base({ date: '2026-11-23', now: new Date('2026-11-23T08:00:00Z') }); // 09:00 local
    expect(local(computeSlots(today)[0]!)).toBe('10:00');
  });

  it('devuelve vacío en días cerrados, pasados o fuera del plazo máximo', () => {
    expect(computeSlots(base({ date: '2026-11-29' }))).toEqual([]); // domingo
    expect(computeSlots(base({ date: '2026-11-22' }))).toEqual([]); // ayer
    expect(computeSlots(base({ date: '2027-03-01', maxAdvanceDays: 30 }))).toEqual([]);
  });

  it('un bloqueo de día completo (vacaciones) elimina todos los huecos', () => {
    const busy = [{ start: localInstant('2026-11-24', 0, TZ).toMillis(), end: localInstant('2026-11-25', 0, TZ).toMillis() }];
    expect(computeSlots(base({ busy }))).toEqual([]);
  });

  it('usa el desfase correcto en los cambios de hora (CEST ↔ CET)', () => {
    const allWeek: BusinessHour[] = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, opens_min: 570, closes_min: 600 }));
    const opts = (date: string) => base({ date, hours: allWeek, now: new Date('2026-03-01T00:00:00Z'), maxAdvanceDays: 365, durationMin: 30 });
    expect(computeSlots(opts('2026-03-28'))[0]).toBe('2026-03-28T08:30:00.000Z'); // CET  (UTC+1)
    expect(computeSlots(opts('2026-03-29'))[0]).toBe('2026-03-29T07:30:00.000Z'); // CEST (UTC+2), día del cambio
    const oct = (date: string) => base({ date, hours: allWeek, now: new Date('2026-10-01T00:00:00Z'), maxAdvanceDays: 365, durationMin: 30 });
    expect(computeSlots(oct('2026-10-24'))[0]).toBe('2026-10-24T07:30:00.000Z'); // CEST
    expect(computeSlots(oct('2026-10-25'))[0]).toBe('2026-10-25T08:30:00.000Z'); // CET, día del cambio
  });
});
