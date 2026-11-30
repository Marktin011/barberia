import 'server-only';
import { computeSlots, toBusy, type BusinessHour } from '@/lib/availability';
import { adminDb } from '@/lib/supabase/admin';
import { addDays, dayRange, formatTime, todayIn, toLocalDate, type ISODate } from '@/lib/time';
import { loadSettings } from './shop';
import type { Service } from '@/types/db';

export interface SlotView { iso: string; label: string }
export interface AvailabilityResult { timezone: string; days: Record<ISODate, SlotView[]> }

const MAX_RANGE_DAYS = 62;

/** Huecos libres por día para un servicio. Lee reservas, bloqueos y eventos ocupados de Google. */
export async function loadAvailability(
  serviceId: string, from: ISODate, to: ISODate, now: Date = new Date(),
): Promise<AvailabilityResult | null> {
  const db = adminDb();
  const [settings, serviceRes, hoursRes] = await Promise.all([
    loadSettings(),
    db.from('services').select('*').eq('id', serviceId).eq('is_active', true).maybeSingle(),
    db.from('business_hours').select('weekday, opens_min, closes_min'),
  ]);
  const service = serviceRes.data as Service | null;
  if (!service) return null;
  if (hoursRes.error) throw new Error(hoursRes.error.message);

  const tz = settings.timezone;
  const today = todayIn(tz, now);
  const first = from < today ? today : from;
  const lastAllowed = addDays(today, settings.max_advance_days);
  let last = to > lastAllowed ? lastAllowed : to;
  if (last > addDays(first, MAX_RANGE_DAYS - 1)) last = addDays(first, MAX_RANGE_DAYS - 1);
  if (first > last) return { timezone: tz, days: {} };

  const { start, end } = dayRange(first, last, tz);
  const [bookings, blocks, external] = await Promise.all([
    db.from('bookings').select('start_at, end_at').neq('status', 'cancelled').lt('start_at', end.toISOString()).gt('end_at', start.toISOString()),
    db.from('availability_blocks').select('start_at, end_at').lt('start_at', end.toISOString()).gt('end_at', start.toISOString()),
    db.from('external_events').select('start_at, end_at').eq('transparency', 'opaque').lt('start_at', end.toISOString()).gt('end_at', start.toISOString()),
  ]);
  for (const r of [bookings, blocks, external]) if (r.error) throw new Error(r.error.message);

  const busy = [...toBusy(bookings.data ?? []), ...toBusy(blocks.data ?? []), ...toBusy(external.data ?? [])];
  const hours = (hoursRes.data ?? []) as BusinessHour[];
  const days: Record<ISODate, SlotView[]> = {};
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const slots = computeSlots({
      date: d, tz, now, durationMin: service.duration_minutes, slotIntervalMin: settings.slot_interval_minutes,
      minNoticeMin: settings.min_notice_minutes, maxAdvanceDays: settings.max_advance_days, hours, busy,
    });
    if (slots.length) days[d] = slots.map((iso) => ({ iso, label: formatTime(iso, tz) }));
  }
  return { timezone: tz, days };
}

/** Comprobación de servidor justo antes de reservar (misma lógica que los huecos mostrados). */
export async function isSlotBookable(serviceId: string, startIso: string, now: Date = new Date()): Promise<boolean> {
  const settings = await loadSettings();
  const iso = new Date(startIso).toISOString();
  const date = toLocalDate(iso, settings.timezone);
  const result = await loadAvailability(serviceId, date, date, now);
  return Boolean(result?.days[date]?.some((s) => s.iso === iso));
}
