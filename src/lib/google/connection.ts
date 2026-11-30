import 'server-only';
import { decrypt, encrypt } from '@/lib/crypto';
import { adminDb } from '@/lib/supabase/admin';
import type { CalendarConnection } from '@/types/db';
import { CalendarApi } from './api';
import { GoogleAuthError, refreshAccessToken, revokeToken } from './oauth';

export async function getConnection(): Promise<CalendarConnection | null> {
  const { data } = await adminDb().from('calendar_connections').select('*').eq('id', 1).maybeSingle();
  return (data as CalendarConnection | null) ?? null;
}

async function accessToken(conn: CalendarConnection, force: boolean): Promise<string> {
  const expires = conn.access_token_expires_at ? Date.parse(conn.access_token_expires_at) : 0;
  if (!force && conn.access_token_ciphertext && expires - Date.now() > 60_000) {
    try { return decrypt(conn.access_token_ciphertext, 'google:access'); } catch { /* se refresca */ }
  }
  try {
    const token = await refreshAccessToken(decrypt(conn.refresh_token_ciphertext, 'google:refresh'));
    const patch = {
      access_token_ciphertext: encrypt(token.access_token, 'google:access'),
      access_token_expires_at: new Date(Date.now() + token.expires_in * 1000).toISOString(),
    };
    await adminDb().from('calendar_connections').update(patch).eq('id', 1);
    Object.assign(conn, patch);
    return token.access_token;
  } catch (e) {
    if (e instanceof GoogleAuthError && e.code === 'invalid_grant') {
      await adminDb().from('calendar_connections')
        .update({ status: 'revoked', last_error: 'Google ha revocado el acceso. Vuelve a conectar la cuenta.' }).eq('id', 1);
    }
    throw e;
  }
}

export const apiFor = (conn: CalendarConnection) => new CalendarApi(conn.calendar_id, (force) => accessToken(conn, force));

/** Desconecta: detiene el canal push, revoca el token en Google y borra tokens y eventos externos. */
export async function disconnectGoogle(): Promise<void> {
  const conn = await getConnection();
  if (!conn) return;
  try {
    if (conn.watch_channel_id && conn.watch_resource_id) {
      await apiFor(conn).stopChannel({ id: conn.watch_channel_id, resourceId: conn.watch_resource_id });
    }
  } catch { /* mejor esfuerzo */ }
  try { await revokeToken(decrypt(conn.refresh_token_ciphertext, 'google:refresh')); } catch { /* mejor esfuerzo */ }
  const db = adminDb();
  await db.from('calendar_connections').delete().eq('id', 1);
  await db.from('external_events').delete().not('google_event_id', 'is', null);
}
