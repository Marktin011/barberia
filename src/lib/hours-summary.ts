import { minutesToHHMM, WEEKDAYS_ES } from '@/lib/utils';

interface Hour { weekday: number; opens_min: number; closes_min: number }

/** Agrupa días consecutivos con el mismo horario: «Lunes a viernes · 09:30–14:00 y 16:00–20:30». */
export function summarizeHours(hours: Hour[]): { days: string; value: string }[] {
  const perDay = [1, 2, 3, 4, 5, 6, 7].map((d) =>
    hours.filter((h) => h.weekday === d).sort((a, b) => a.opens_min - b.opens_min)
      .map((h) => `${minutesToHHMM(h.opens_min)}–${minutesToHHMM(h.closes_min)}`).join(' y ') || 'Cerrado');

  const groups: { from: number; to: number; value: string }[] = [];
  perDay.forEach((value, i) => {
    const last = groups[groups.length - 1];
    if (last && last.value === value) last.to = i + 1;
    else groups.push({ from: i + 1, to: i + 1, value });
  });
  return groups.map((g) => ({
    value: g.value,
    days: g.from === g.to ? WEEKDAYS_ES[g.from]! : g.to - g.from === 1
      ? `${WEEKDAYS_ES[g.from]} y ${WEEKDAYS_ES[g.to]!.toLowerCase()}`
      : `${WEEKDAYS_ES[g.from]} a ${WEEKDAYS_ES[g.to]!.toLowerCase()}`,
  }));
}
