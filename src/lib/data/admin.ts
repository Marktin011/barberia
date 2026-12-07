import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { adminDb } from '@/lib/supabase/admin';
import { addDays, dayRange, isoWeekday, localInstant, minutesOfDay, toLocalDate, todayIn, type ISODate } from '@/lib/time';
import type {
  AvailabilityBlock, BookingWithCustomer, BusinessHourRow, BusinessSettings, Customer, CustomerStats, ExternalEvent,
  NotificationLog, NotificationQueueRow, Service,
} from '@/types/db';
import { DateTime } from 'luxon';

type Sb = SupabaseClient;
const must = <T,>(res: { data: T | null; error: { message: string } | null }, what: string): T => {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data as T;
};

export async function loadAdminSettings(sb: Sb) {
  const settings = must(await sb.from('business_settings').select('*').eq('id', 1).single(), 'ajustes') as BusinessSettings;
  const hours = must(await sb.from('business_hours').select('*').order('weekday').order('opens_min'), 'horario') as BusinessHourRow[];
  return { settings, hours };
}

/* ───────────── Calendario ───────────── */

export type CalView = 'day' | 'week' | 'month';
export interface Segment { date: ISODate; startMin: number; endMin: number }
export interface CalBooking {
  id: string; status: BookingWithCustomer['status']; serviceId: string | null; serviceName: string; priceCents: number; durationMinutes: number;
  customerId: string; customerName: string; firstName: string; lastName: string; phone: string; notes: string; internalNotes: string;
  source: 'web' | 'admin'; syncStatus: BookingWithCustomer['calendar_sync_status']; syncError: string | null;
  startIso: string; endIso: string; date: ISODate; startMin: number; endMin: number;
}
export interface CalBlock { id: string; kind: AvailabilityBlock['kind']; title: string; note: string; startIso: string; endIso: string; segments: Segment[] }
export interface CalExternal { id: string; summary: string; allDay: boolean; segments: Segment[] }

export function segmentsFor(startIso: string, endIso: string, days: ISODate[], tz: string): Segment[] {
  const s = Date.parse(startIso);
  const e = Date.parse(endIso);
  const out: Segment[] = [];
  for (const date of days) {
    const d0 = localInstant(date, 0, tz).toMillis();
    const d1 = localInstant(date, 1440, tz).toMillis();
    if (s >= d1 || e <= d0) continue;
    const a = Math.max(s, d0);
    const b = Math.min(e, d1);
    out.push({ date, startMin: a <= d0 ? 0 : minutesOfDay(new Date(a), tz), endMin: b >= d1 ? 1440 : minutesOfDay(new Date(b), tz) });
  }
  return out;
}

function visibleDays(view: CalView, focus: ISODate): ISODate[] {
  if (view === 'day') return [focus];
  const dt = DateTime.fromISO(focus, { zone: 'utc' });
  if (view === 'week') {
    const start = dt.startOf('week').toISODate() ?? focus;
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }
  const gridStart = dt.startOf('month').startOf('week').toISODate() ?? focus;
  return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
}

export async function loadCalendar(sb: Sb, view: CalView, focus: ISODate) {
  const { settings, hours } = await loadAdminSettings(sb);
  const tz = settings.timezone;
  const days = visibleDays(view, focus);
  const { start, end } = dayRange(days[0]!, days[days.length - 1]!, tz);
  const [from, to] = [start.toISOString(), end.toISOString()];

  const [bookingRows, blockRows, externalRows, serviceRows, customerRows] = await Promise.all([
    sb.from('bookings').select('*, customer:customers(*)').lt('start_at', to).gt('end_at', from).order('start_at'),
    sb.from('availability_blocks').select('*').lt('start_at', to).gt('end_at', from).order('start_at'),
    sb.from('external_events').select('*').lt('start_at', to).gt('end_at', from).eq('transparency', 'opaque'),
    sb.from('services').select('*').order('sort_order').order('name'),
    sb.from('customers').select('id, first_name, last_name, phone_e164').order('created_at', { ascending: false }).limit(500),
  ]);

  const bookings: CalBooking[] = (must(bookingRows, 'citas') as BookingWithCustomer[]).map((b) => ({
    id: b.id, status: b.status, serviceId: b.service_id, serviceName: b.service_name, priceCents: b.service_price_cents,
    durationMinutes: b.duration_minutes, customerId: b.customer_id,
    customerName: `${b.customer.first_name} ${b.customer.last_name}`.trim(), firstName: b.customer.first_name, lastName: b.customer.last_name,
    phone: b.customer.phone_e164, notes: b.notes, internalNotes: b.internal_notes, source: b.source,
    syncStatus: b.calendar_sync_status, syncError: b.calendar_sync_error, startIso: b.start_at, endIso: b.end_at,
    date: toLocalDate(b.start_at, tz), startMin: minutesOfDay(b.start_at, tz),
    endMin: Math.max(minutesOfDay(b.end_at, tz), minutesOfDay(b.start_at, tz) + 5),
  }));
  const blocks: CalBlock[] = (must(blockRows, 'bloqueos') as AvailabilityBlock[]).map((b) => ({
    id: b.id, kind: b.kind, title: b.title, note: b.note, startIso: b.start_at, endIso: b.end_at, segments: segmentsFor(b.start_at, b.end_at, days, tz),
  }));
  const externals: CalExternal[] = (must(externalRows, 'eventos de Google') as ExternalEvent[]).map((e) => ({
    id: e.google_event_id, summary: e.summary, allDay: e.all_day, segments: segmentsFor(e.start_at, e.end_at, days, tz),
  }));

  // Rango vertical visible: horario comercial de los días mostrados + cualquier cosa fuera de horario.
  const weekdays = new Set(days.map(isoWeekday));
  const openRanges = hours.filter((h) => weekdays.has(h.weekday));
  let gridStart = openRanges.length ? Math.min(...openRanges.map((h) => h.opens_min)) : 540;
  let gridEnd = openRanges.length ? Math.max(...openRanges.map((h) => h.closes_min)) : 1260;
  for (const b of bookings) { gridStart = Math.min(gridStart, b.startMin); gridEnd = Math.max(gridEnd, b.endMin); }
  gridStart = Math.max(0, Math.floor((gridStart - 30) / 60) * 60);
  gridEnd = Math.min(1440, Math.ceil((gridEnd + 30) / 60) * 60);

  const openByWeekday: Record<number, { start: number; end: number }[]> = {};
  for (const h of hours) (openByWeekday[h.weekday] ??= []).push({ start: h.opens_min, end: h.closes_min });

  const dt = DateTime.fromISO(focus, { zone: 'utc' }).setLocale('es');
  const title = view === 'day' ? dt.toFormat("cccc d 'de' LLLL yyyy")
    : view === 'week' ? `${DateTime.fromISO(days[0]!, { zone: 'utc' }).setLocale('es').toFormat('d LLL')} – ${DateTime.fromISO(days[6]!, { zone: 'utc' }).setLocale('es').toFormat('d LLL yyyy')}`
    : dt.toFormat('LLLL yyyy');

  return {
    tz, title, days, gridStart, gridEnd, openByWeekday, bookings, blocks, externals,
    today: todayIn(tz), nowMin: minutesOfDay(new Date(), tz), slotInterval: settings.slot_interval_minutes,
    services: (must(serviceRows, 'servicios') as Service[]),
    customers: (must(customerRows, 'clientes') as Pick<Customer, 'id' | 'first_name' | 'last_name' | 'phone_e164'>[]),
  };
}

/* ───────────── Dashboard ───────────── */

export async function loadDashboard(sb: Sb) {
  const { settings } = await loadAdminSettings(sb);
  const tz = settings.timezone;
  const now = new Date();
  const today = todayIn(tz, now);
  const dayStart = localInstant(today, 0, tz);
  const monthStart = dayStart.startOf('month');
  const since14 = dayStart.minus({ days: 13 });
  const since30 = dayStart.minus({ days: 30 });

  const count = async (q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const r = await q; if (r.error) throw new Error(r.error.message); return r.count ?? 0;
  };
  const [todayRows, upcomingRows, recentRows, monthRows, cancelled30, customers, failedMessages, failedSync, cancelledRows, conn, tomorrowRows] = await Promise.all([
    // (la consulta de mañana va al final de la lista)
    sb.from('bookings').select('*, customer:customers(*)').neq('status', 'cancelled').gte('start_at', dayStart.toISO()!).lt('start_at', dayStart.plus({ days: 1 }).toISO()!).order('start_at'),
    sb.from('bookings').select('*, customer:customers(*)').eq('status', 'confirmed').gte('start_at', dayStart.plus({ days: 1 }).toISO()!).order('start_at').limit(8),
    sb.from('bookings').select('start_at, status, service_price_cents').neq('status', 'cancelled').gte('start_at', since14.toISO()!).lt('start_at', dayStart.plus({ days: 1 }).toISO()!),
    sb.from('bookings').select('service_price_cents, status').in('status', ['confirmed', 'completed']).gte('start_at', monthStart.toISO()!).lt('start_at', monthStart.plus({ months: 1 }).toISO()!),
    count(sb.from('bookings').select('id', { count: 'exact', head: true }).eq('status', 'cancelled').gte('cancelled_at', since30.toISO()!)),
    count(sb.from('customers').select('id', { count: 'exact', head: true })),
    count(sb.from('notification_queue').select('id', { count: 'exact', head: true }).eq('status', 'failed')),
    count(sb.from('bookings').select('id', { count: 'exact', head: true }).eq('calendar_sync_status', 'failed')),
    sb.from('bookings').select('*, customer:customers(*)').eq('status', 'cancelled').order('cancelled_at', { ascending: false }).limit(5),
    adminDb().from('calendar_connections').select('status, last_error, last_sync_at, consecutive_failures').eq('id', 1).maybeSingle(),
    sb.from('bookings').select('*, customer:customers(*)').eq('status', 'confirmed')
      .gte('start_at', dayStart.plus({ days: 1 }).toISO()!).lt('start_at', dayStart.plus({ days: 2 }).toISO()!).order('start_at'),
  ]);

  const todayList = must(todayRows, 'hoy') as BookingWithCustomer[];
  const upcoming = must(upcomingRows, 'próximas') as BookingWithCustomer[];
  const month = must(monthRows, 'mes') as { service_price_cents: number }[];
  const perDay = new Map<string, number>();
  for (const r of must(recentRows, 'actividad') as { start_at: string }[]) {
    const d = toLocalDate(r.start_at, tz);
    perDay.set(d, (perDay.get(d) ?? 0) + 1);
  }
  const bars = Array.from({ length: 14 }, (_, i) => { const d = addDays(today, i - 13); return { date: d, count: perDay.get(d) ?? 0 }; });

  const activityRows = must(await sb.from('bookings').select('*, customer:customers(*)').order('created_at', { ascending: false }).limit(8), 'actividad') as BookingWithCustomer[];
  const cancelledList = must(cancelledRows, 'canceladas') as BookingWithCustomer[];
  const activity = [
    ...activityRows.map((b) => ({ at: b.created_at, kind: 'created' as const, b })),
    ...cancelledList.map((b) => ({ at: b.cancelled_at ?? b.updated_at, kind: 'cancelled' as const, b })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 8);

  return {
    tz, today, todayList, upcoming, activity, bars, cancelled30, customers,
    revenueMonthCents: month.reduce((s, r) => s + r.service_price_cents, 0),
    revenueTodayCents: todayList.filter((b) => b.status !== 'no_show').reduce((s, b) => s + b.service_price_cents, 0),
    failedMessages, failedSync,
    google: (conn.data as { status: string; last_error: string | null; last_sync_at: string | null; consecutive_failures: number } | null) ?? null,
    whatsappEnabled: settings.whatsapp_enabled,
    shopName: settings.name,
    tomorrowList: must(tomorrowRows, 'mañana') as BookingWithCustomer[],
  };
}

/* ───────────── Clientes ───────────── */

export const CUSTOMERS_PAGE_SIZE = 25;

export async function loadCustomers(sb: Sb, q: string, page: number) {
  let query = sb.from('customers').select('*', { count: 'exact' }).order('first_name').order('last_name')
    .range(page * CUSTOMERS_PAGE_SIZE, (page + 1) * CUSTOMERS_PAGE_SIZE - 1);
  const term = q.trim().replace(/[%,()]/g, ' ').slice(0, 60);
  if (term) {
    const digits = term.replace(/\D/g, '');
    query = query.or([`first_name.ilike.%${term}%`, `last_name.ilike.%${term}%`, ...(digits.length >= 3 ? [`phone_e164.ilike.%${digits}%`] : [])].join(','));
  }
  const res = await query;
  if (res.error) throw new Error(res.error.message);
  const customers = (res.data ?? []) as Customer[];
  const stats = customers.length
    ? must(await sb.from('customer_stats').select('*').in('customer_id', customers.map((c) => c.id)), 'estadísticas') as CustomerStats[]
    : [];
  const byId = new Map(stats.map((s) => [s.customer_id, s]));
  const { settings } = await loadAdminSettings(sb);
  return { customers: customers.map((c) => ({ ...c, stats: byId.get(c.id) ?? null })), total: res.count ?? 0, tz: settings.timezone };
}

export async function loadCustomer(sb: Sb, id: string) {
  const [customer, bookings, stats, { settings }] = await Promise.all([
    sb.from('customers').select('*').eq('id', id).maybeSingle(),
    sb.from('bookings').select('*').eq('customer_id', id).order('start_at', { ascending: false }).limit(200),
    sb.from('customer_stats').select('*').eq('customer_id', id).maybeSingle(),
    loadAdminSettings(sb),
  ]);
  if (!customer.data) return null;
  return {
    customer: customer.data as Customer, bookings: (bookings.data ?? []) as BookingWithCustomer[],
    stats: (stats.data as CustomerStats | null) ?? null, tz: settings.timezone,
  };
}

/* ───────────── Mensajes ───────────── */

export async function loadMessages(sb: Sb) {
  const [logs, queue, pending, { settings }] = await Promise.all([
    sb.from('notification_logs').select('*').order('created_at', { ascending: false }).limit(40),
    sb.from('notification_queue').select('*').in('status', ['failed', 'pending', 'processing']).order('run_at', { ascending: true }).limit(40),
    sb.from('notification_queue').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    loadAdminSettings(sb),
  ]);
  return {
    logs: (logs.data ?? []) as NotificationLog[], queue: (queue.data ?? []) as NotificationQueueRow[],
    pendingCount: pending.count ?? 0, tz: settings.timezone,
  };
}
