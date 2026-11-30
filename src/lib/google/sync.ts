import 'server-only';
import { randomUUID } from 'node:crypto';
import { randomToken, sha256Hex } from '@/lib/crypto';
import { loadSettings } from '@/lib/data/shop';
import { env } from '@/lib/env';
import { adminDb } from '@/lib/supabase/admin';
import { errorMessage, safeLog } from '@/lib/utils';
import type { BookingWithCustomer, CalendarConnection } from '@/types/db';
import { CalendarApi, GoogleApiError, type GoogleEvent } from './api';
import { apiFor, getConnection } from './connection';
import { bookingToEvent, classifyEvent, eventIdForBooking, eventTimes, fallbackEventId, isBlocking, sameTimes, type EventBody } from './mapping';

const chunk = <T,>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, i * size + size));
const isGone = (e: unknown) => e instanceof GoogleApiError && (e.status === 404 || e.status === 410);

/* ───────────────────────── Salida: BD → Google ───────────────────────── */

export type OutboundResult = 'synced' | 'skipped' | 'retry' | 'failed';
const MAX_ATTEMPTS = 8;
export const syncBackoffMs = (attempt: number) => Math.min(30_000 * 2 ** attempt, 3_600_000);

async function upsertEvent(api: CalendarApi, booking: BookingWithCustomer, body: EventBody): Promise<GoogleEvent> {
  const id = booking.google_event_id ?? eventIdForBooking(booking.id);
  if (booking.google_event_id) {
    try { return await api.patch(id, body); } catch (e) { if (!isGone(e)) throw e; }
  }
  try {
    return await api.insert({ ...body, id });
  } catch (e) {
    if (!(e instanceof GoogleApiError) || e.status !== 409) throw e;
    // El evento ya existe (reintento tras perder la respuesta, o evento borrado en Google): se actualiza/restaura.
    try { return await api.patch(id, body); } catch (e2) { if (!isGone(e2)) throw e2; }
    return api.insert({ ...body, id: fallbackEventId(booking.id) });
  }
}

/** Refleja en Google Calendar el estado actual de una reserva (crear, actualizar o eliminar). Idempotente. */
export async function syncBookingToGoogle(bookingId: string): Promise<OutboundResult> {
  const conn = await getConnection();
  if (!conn || conn.status !== 'active') return 'skipped'; // se mantiene "pending" hasta que haya conexión
  const db = adminDb();
  const { data } = await db.from('bookings').select('*, customer:customers(*)').eq('id', bookingId).maybeSingle();
  const booking = data as BookingWithCustomer | null;
  if (!booking) return 'skipped';

  try {
    const api = apiFor(conn);
    let eventId = booking.google_event_id;
    let etag = booking.google_event_etag;
    if (booking.status === 'cancelled') {
      if (eventId) await api.remove(eventId);
    } else {
      const settings = await loadSettings();
      const saved = await upsertEvent(api, booking, bookingToEvent(booking, {
        timezone: settings.timezone, adminUrl: `${env.appUrl}/admin/calendario`,
      }));
      eventId = saved.id;
      etag = saved.etag ?? null;
    }
    const { error } = await db.rpc('mark_booking_synced', {
      p_booking_id: booking.id, p_snapshot: booking.updated_at, p_event_id: eventId, p_etag: etag,
    });
    if (error) throw new Error(error.message);
    return 'synced';
  } catch (e) {
    const apiError = e instanceof GoogleApiError ? e : null;
    const retryable = !apiError || apiError.retryable || apiError.status === 401;
    const attempts = booking.calendar_sync_attempts + 1;
    const failed = !retryable || attempts >= MAX_ATTEMPTS;
    await db.from('bookings').update({
      calendar_sync_status: failed ? 'failed' : 'pending',
      calendar_sync_attempts: attempts,
      calendar_sync_next_at: new Date(Date.now() + syncBackoffMs(attempts)).toISOString(),
      calendar_sync_error: errorMessage(e).slice(0, 300),
    }).eq('id', booking.id);
    safeLog('google_outbound', { booking: booking.id, attempts, failed, error: errorMessage(e).slice(0, 200) });
    return failed ? 'failed' : 'retry';
  }
}

/** Procesa reservas pendientes de sincronizar (con espera creciente entre reintentos). */
export async function syncDueBookings(limit = 20): Promise<{ processed: number; synced: number; skipped?: string }> {
  const db = adminDb();
  await db.from('bookings').update({ calendar_sync_status: 'not_applicable' })
    .in('calendar_sync_status', ['pending', 'failed']).lt('end_at', new Date(Date.now() - 2 * 86_400_000).toISOString());
  const conn = await getConnection();
  if (!conn || conn.status !== 'active') return { processed: 0, synced: 0, skipped: 'no_connection' };

  const { data } = await db.from('bookings').select('id').eq('calendar_sync_status', 'pending')
    .lte('calendar_sync_next_at', new Date().toISOString()).order('calendar_sync_next_at').limit(limit);
  let synced = 0;
  for (const row of data ?? []) if ((await syncBookingToGoogle(row.id as string)) === 'synced') synced += 1;
  return { processed: data?.length ?? 0, synced };
}

export async function retryCalendarSync(bookingId: string): Promise<OutboundResult> {
  await adminDb().from('bookings').update({
    calendar_sync_status: 'pending', calendar_sync_attempts: 0, calendar_sync_next_at: new Date().toISOString(), calendar_sync_error: null,
  }).eq('id', bookingId);
  return syncBookingToGoogle(bookingId);
}

/* ───────────────────────── Entrada: Google → BD ───────────────────────── */

export interface InboundSummary {
  mode: 'full' | 'incremental' | 'skipped' | 'busy';
  upserted: number; removed: number; restored: number; error?: string;
}

/** Aplica un lote de eventos: los ajenos ocupan agenda; los nuestros se contrastan con la BD (la BD manda). */
async function applyEvents(events: GoogleEvent[], tz: string, summary: InboundSummary): Promise<void> {
  const db = adminDb();
  const upserts: Record<string, unknown>[] = [];
  const deletes: string[] = [];
  const ours: { ev: GoogleEvent; bookingId: string }[] = [];

  for (const ev of events) {
    const kind = classifyEvent(ev);
    if (kind.kind === 'ours') { ours.push({ ev, bookingId: kind.bookingId }); continue; }
    const times = ev.status === 'cancelled' ? null : eventTimes(ev, tz);
    if (!times || !isBlocking(ev)) { deletes.push(ev.id); continue; }
    upserts.push({
      google_event_id: ev.id, summary: (ev.summary ?? '').slice(0, 200), start_at: times.start.toISOString(),
      end_at: times.end.toISOString(), all_day: times.allDay, transparency: 'opaque',
      status: ev.status === 'tentative' ? 'tentative' : 'confirmed', etag: ev.etag ?? null, synced_at: new Date().toISOString(),
    });
  }

  for (const part of chunk(upserts, 200)) {
    const { error } = await db.from('external_events').upsert(part, { onConflict: 'google_event_id' });
    if (error) throw new Error(`external_events: ${error.message}`);
  }
  for (const part of chunk(deletes, 100)) {
    const { error } = await db.from('external_events').delete().in('google_event_id', part);
    if (error) throw new Error(`external_events: ${error.message}`);
  }
  summary.upserted += upserts.length;
  summary.removed += deletes.length;
  if (ours.length) await reconcileOurs(ours, summary);
}

async function reconcileOurs(ours: { ev: GoogleEvent; bookingId: string }[], summary: InboundSummary): Promise<void> {
  const db = adminDb();
  const { data } = await db.from('bookings').select('id, status, start_at, end_at, google_event_etag').in('id', ours.map((o) => o.bookingId));
  const byId = new Map((data ?? []).map((b) => [b.id as string, b as { id: string; status: string; start_at: string; end_at: string; google_event_etag: string | null }]));
  const revert: string[] = [];

  for (const { ev, bookingId } of ours) {
    const b = byId.get(bookingId);
    if (!b) continue;
    if (ev.etag && ev.etag === b.google_event_etag) continue; // eco de nuestra propia escritura: no hacer nada (evita bucles)
    const deleted = ev.status === 'cancelled';
    const diverged = b.status === 'cancelled' ? !deleted : deleted || !sameTimes(ev, b);
    if (diverged) revert.push(b.id);
    else if (ev.etag) await db.from('bookings').update({ google_event_etag: ev.etag }).eq('id', b.id);
  }
  if (!revert.length) return;
  // La base de datos es la fuente de verdad: se restaura el evento tal y como está la reserva.
  await db.from('bookings').update({
    calendar_sync_status: 'pending', calendar_sync_attempts: 0, calendar_sync_next_at: new Date().toISOString(),
    calendar_sync_error: 'Se detectó un cambio en Google Calendar; se restaura el estado de la reserva.',
  }).in('id', revert);
  for (const id of revert.slice(0, 20)) if ((await syncBookingToGoogle(id)) === 'synced') summary.restored += 1;
}

async function listAll(api: CalendarApi, query: Record<string, string | undefined>) {
  const events: GoogleEvent[] = [];
  let pageToken: string | undefined;
  let nextSyncToken: string | undefined;
  do {
    const page = await api.list({ ...query, singleEvents: 'true', maxResults: '250', pageToken });
    events.push(...(page.items ?? []));
    pageToken = page.nextPageToken;
    nextSyncToken = page.nextSyncToken ?? nextSyncToken;
  } while (pageToken);
  return { events, nextSyncToken };
}

/** Sincronización completa (mark & sweep): reconstruye los eventos externos y obtiene un syncToken nuevo. */
async function fullSync(conn: CalendarConnection, summary: InboundSummary): Promise<void> {
  const db = adminDb();
  const settings = await loadSettings();
  const runStart = new Date();
  const timeMin = new Date(runStart.getTime() - 86_400_000).toISOString();
  const timeMax = new Date(runStart.getTime() + (settings.max_advance_days + 30) * 86_400_000).toISOString();
  const { events, nextSyncToken } = await listAll(apiFor(conn), { timeMin, timeMax });
  await applyEvents(events, settings.timezone, summary);
  // Lo que no ha vuelto a aparecer en esta pasada ya no existe en Google.
  await db.from('external_events').delete().lt('synced_at', runStart.toISOString()).gte('end_at', timeMin);
  await db.from('calendar_connections').update({ sync_token: nextSyncToken ?? null, last_full_sync_at: runStart.toISOString() }).eq('id', 1);
  summary.mode = 'full';
}

async function incrementalSync(conn: CalendarConnection, summary: InboundSummary): Promise<void> {
  const settings = await loadSettings();
  const { events, nextSyncToken } = await listAll(apiFor(conn), { syncToken: conn.sync_token ?? undefined });
  await applyEvents(events, settings.timezone, summary);
  if (nextSyncToken) await adminDb().from('calendar_connections').update({ sync_token: nextSyncToken }).eq('id', 1);
  summary.mode = 'incremental';
}

/**
 * Trae los cambios de Google. Una "licencia" en BD evita ejecuciones simultáneas; si llega un aviso
 * mientras se sincroniza, se repite la pasada. Un 410 (syncToken caducado) provoca una sincronización completa.
 */
export async function syncInbound(opts: { forceFull?: boolean } = {}): Promise<InboundSummary> {
  const db = adminDb();
  const summary: InboundSummary = { mode: 'skipped', upserted: 0, removed: 0, restored: 0 };
  const current = await getConnection();
  if (!current || current.status !== 'active') return summary;

  const now = new Date().toISOString();
  const { data: lease } = await db.from('calendar_connections')
    .update({ sync_lock_until: new Date(Date.now() + 120_000).toISOString() })
    .eq('id', 1).or(`sync_lock_until.is.null,sync_lock_until.lt.${now}`).select('*');
  if (!lease?.length) {
    await db.from('calendar_connections').update({ resync_requested: true }).eq('id', 1);
    return { ...summary, mode: 'busy' };
  }

  let conn = lease[0] as CalendarConnection;
  let forceFull = opts.forceFull ?? false;
  try {
    for (let round = 0; round < 3; round++) {
      await db.from('calendar_connections').update({ resync_requested: false }).eq('id', 1);
      const full = forceFull || !conn.sync_token;
      try {
        await (full ? fullSync(conn, summary) : incrementalSync(conn, summary));
      } catch (e) {
        if (!full && e instanceof GoogleApiError && e.status === 410) await fullSync(conn, summary);
        else throw e;
      }
      forceFull = false;
      const { data: fresh } = await db.from('calendar_connections').select('*').eq('id', 1).single();
      conn = fresh as CalendarConnection;
      if (!conn.resync_requested) break;
    }
    await db.from('calendar_connections').update({ last_sync_at: new Date().toISOString(), consecutive_failures: 0, last_error: null }).eq('id', 1);
  } catch (e) {
    summary.error = errorMessage(e).slice(0, 300);
    safeLog('google_inbound', { error: summary.error });
    await db.from('calendar_connections')
      .update({ consecutive_failures: Math.min((conn.consecutive_failures ?? 0) + 1, 32000), last_error: summary.error }).eq('id', 1);
  } finally {
    await db.from('calendar_connections').update({ sync_lock_until: null }).eq('id', 1);
  }
  return summary;
}

/* ───────────────────────── Notificaciones push (watch channels) ───────────────────────── */

const RENEW_MARGIN_MS = 48 * 3_600_000;

/** Crea (o renueva) el canal de notificaciones. Si falla, la app sigue funcionando por sondeo periódico. */
export async function ensureWatch(force = false): Promise<void> {
  const conn = await getConnection();
  if (!conn || conn.status !== 'active') return;
  const expires = conn.watch_expires_at ? Date.parse(conn.watch_expires_at) : 0;
  if (!force && conn.watch_channel_id && expires - Date.now() > RENEW_MARGIN_MS) return;

  const db = adminDb();
  if (!env.appUrl.startsWith('https://')) {
    await db.from('calendar_connections').update({ watch_error: 'Las notificaciones push requieren una URL pública HTTPS. Se usa sincronización periódica.' }).eq('id', 1);
    return;
  }
  try {
    const api = apiFor(conn);
    const token = randomToken(24);
    const channel = await api.watch({
      id: randomUUID(), type: 'web_hook', address: `${env.appUrl}/api/webhooks/google-calendar`, token, params: { ttl: '604800' },
    });
    await db.from('calendar_connections').update({
      watch_channel_id: channel.id, watch_resource_id: channel.resourceId, watch_token_hash: sha256Hex(token),
      watch_expires_at: channel.expiration ? new Date(Number(channel.expiration)).toISOString() : null, watch_error: null,
    }).eq('id', 1);
    // El canal anterior se cierra solo después de tener el nuevo (sin huecos de cobertura).
    if (conn.watch_channel_id && conn.watch_resource_id) {
      await api.stopChannel({ id: conn.watch_channel_id, resourceId: conn.watch_resource_id }).catch(() => undefined);
    }
  } catch (e) {
    await db.from('calendar_connections').update({ watch_error: errorMessage(e).slice(0, 300) }).eq('id', 1);
  }
}

/** Tras conectar: vuelca las reservas futuras existentes, lee el calendario y abre el canal push. */
export async function initialSync(): Promise<void> {
  const db = adminDb();
  await db.from('bookings').update({
    calendar_sync_status: 'pending', calendar_sync_attempts: 0, calendar_sync_next_at: new Date().toISOString(), calendar_sync_error: null,
  }).neq('status', 'cancelled').gt('end_at', new Date().toISOString());
  await syncInbound({ forceFull: true });
  await ensureWatch(true);
  await syncDueBookings(50);
}
