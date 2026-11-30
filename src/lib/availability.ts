import { addDays, isoWeekday, localInstant, todayIn, type ISODate } from './time';

export interface BusinessHour { weekday: number; opens_min: number; closes_min: number }
/** Intervalo ocupado en milisegundos epoch, semiabierto [start, end). */
export interface BusyInterval { start: number; end: number }

export interface SlotOptions {
  date: ISODate;
  tz: string;
  now: Date;
  durationMin: number;
  slotIntervalMin: number;
  minNoticeMin: number;
  maxAdvanceDays: number;
  hours: BusinessHour[];
  busy: BusyInterval[];
}

export const toBusy = (rows: { start_at: string; end_at: string }[]): BusyInterval[] =>
  rows.map((r) => ({ start: Date.parse(r.start_at), end: Date.parse(r.end_at) }));

/**
 * Horas de inicio disponibles (ISO UTC) para un día local.
 * Función pura: la misma lógica se usa para mostrar huecos y para validar la reserva en el servidor.
 * (La BD vuelve a garantizar la ausencia de solapamientos con una restricción EXCLUDE.)
 */
export function computeSlots(o: SlotOptions): string[] {
  const today = todayIn(o.tz, o.now);
  if (o.date < today || o.date > addDays(today, o.maxAdvanceDays)) return [];

  const earliest = o.now.getTime() + o.minNoticeMin * 60_000;
  const weekday = isoWeekday(o.date);
  const dayHours = o.hours.filter((h) => h.weekday === weekday).sort((a, b) => a.opens_min - b.opens_min);
  const slots: string[] = [];

  for (const h of dayHours) {
    for (let m = h.opens_min; m + o.durationMin <= h.closes_min; m += o.slotIntervalMin) {
      const start = localInstant(o.date, m, o.tz).toMillis();
      const end = start + o.durationMin * 60_000;
      if (start < earliest) continue;
      if (o.busy.some((b) => start < b.end && end > b.start)) continue;
      slots.push(new Date(start).toISOString());
    }
  }
  return slots;
}
