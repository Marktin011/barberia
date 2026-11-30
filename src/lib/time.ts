import { DateTime, IANAZone } from 'luxon';

export const DEFAULT_TZ = 'Europe/Madrid';
export type ISODate = string; // YYYY-MM-DD en la zona horaria del negocio

export const isValidTimezone = (tz: string) => IANAZone.isValidZone(tz);
export const isISODate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && DateTime.fromISO(value, { zone: 'utc' }).isValid;

/** Instante local (hora de pared) → DateTime. Correcto en días de cambio horario porque usa hora de pared, no minutos transcurridos. */
export function localInstant(date: ISODate, minutes: number, tz: string): DateTime {
  if (minutes >= 1440) return localInstant(date, 0, tz).plus({ days: 1 });
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return DateTime.fromObject(
    { year: y, month: m, day: d, hour: Math.floor(minutes / 60), minute: minutes % 60 },
    { zone: tz },
  );
}

export const todayIn = (tz: string, now: Date = new Date()): ISODate =>
  DateTime.fromJSDate(now, { zone: tz }).toISODate() ?? '';

export const toLocalDate = (instant: Date | string, tz: string): ISODate => {
  const dt = typeof instant === 'string' ? DateTime.fromISO(instant, { zone: tz }) : DateTime.fromJSDate(instant, { zone: tz });
  return dt.toISODate() ?? '';
};

export function minutesOfDay(instant: Date | string, tz: string): number {
  const dt = typeof instant === 'string' ? DateTime.fromISO(instant, { zone: tz }) : DateTime.fromJSDate(instant, { zone: tz });
  return dt.hour * 60 + dt.minute;
}

export const isoWeekday = (date: ISODate): number => DateTime.fromISO(date, { zone: 'utc' }).weekday;
export const addDays = (date: ISODate, days: number): ISODate =>
  DateTime.fromISO(date, { zone: 'utc' }).plus({ days }).toISODate() ?? date;

/** 'YYYY-MM-DD' + 'HH:mm' (hora local del negocio) → instante UTC. */
export function parseLocal(date: ISODate, time: string, tz: string): Date | null {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m || !isISODate(date) || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  const dt = localInstant(date, Number(m[1]) * 60 + Number(m[2]), tz);
  return dt.isValid ? dt.toJSDate() : null;
}

const fmt = (instant: Date | string, tz: string) =>
  (typeof instant === 'string' ? DateTime.fromISO(instant, { zone: tz }) : DateTime.fromJSDate(instant, { zone: tz })).setLocale('es');

export const formatLongDate = (i: Date | string, tz: string) => fmt(i, tz).toFormat("cccc d 'de' LLLL");
export const formatTime = (i: Date | string, tz: string) => fmt(i, tz).toFormat('HH:mm');
export const formatDateTime = (i: Date | string, tz: string) => fmt(i, tz).toFormat("ccc d LLL, HH:mm");
export const formatShortDate = (i: Date | string, tz: string) => fmt(i, tz).toFormat('d LLL yyyy');

/** Rango UTC [inicio, fin) de un conjunto de días locales. */
export function dayRange(fromDate: ISODate, toDateInclusive: ISODate, tz: string): { start: Date; end: Date } {
  return {
    start: localInstant(fromDate, 0, tz).toJSDate(),
    end: localInstant(toDateInclusive, 0, tz).plus({ days: 1 }).toJSDate(),
  };
}
