import { describe, expect, it } from 'vitest';
import { nextAutoStep } from '@/lib/booking-nav';

const base = { currentKey: 's:2026-12', cursorIdx: 2026 * 12 + 12, limitIdx: 2027 * 12 + 2 };

describe('salto automático del calendario', () => {
  it('REGRESIÓN: no salta de mes mientras el mes actual aún no se ha cargado (antes se iba de diciembre a enero)', () => {
    expect(nextAutoStep({ ...base, loadedKey: null, availableCount: 0 })).toBe('wait');
    expect(nextAutoStep({ ...base, loadedKey: 's:2026-11', availableCount: 0 })).toBe('wait');
  });
  it('si el mes cargado tiene huecos, se queda en él y selecciona el primer día', () => {
    expect(nextAutoStep({ ...base, loadedKey: 's:2026-12', availableCount: 5 })).toBe('select');
  });
  it('solo avanza al siguiente mes si el mes cargado está realmente vacío', () => {
    expect(nextAutoStep({ ...base, loadedKey: 's:2026-12', availableCount: 0 })).toBe('advance');
  });
  it('se detiene al llegar al límite de reserva anticipada', () => {
    expect(nextAutoStep({ ...base, cursorIdx: base.limitIdx, loadedKey: 's:2026-12', availableCount: 0 })).toBe('stop');
  });
  it('simulación: diciembre con huecos → se muestra diciembre; diciembre vacío → enero', () => {
    const run = (data: Record<string, number>) => {
      let month = 12, year = 2026, loaded: string | null = null;
      for (let i = 0; i < 6; i++) {
        const key = `s:${year}-${String(month).padStart(2, '0')}`;
        const step = nextAutoStep({ loadedKey: loaded, currentKey: key, availableCount: 0, cursorIdx: 0, limitIdx: 99 }); // aún sin cargar
        expect(step).toBe('wait');
        loaded = key; // llega la respuesta del servidor
        const s2 = nextAutoStep({ loadedKey: loaded, currentKey: key, availableCount: data[key] ?? 0, cursorIdx: 0, limitIdx: 99 });
        if (s2 === 'select') return key;
        month += 1; if (month > 12) { month = 1; year += 1; }
      }
      return null;
    };
    expect(run({ 's:2026-12': 3, 's:2027-01': 20 })).toBe('s:2026-12');
    expect(run({ 's:2026-12': 0, 's:2027-01': 20 })).toBe('s:2027-01');
  });
});
