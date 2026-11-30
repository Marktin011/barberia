import 'server-only';
import { adminDb } from '@/lib/supabase/admin';
import { safeLog } from '@/lib/utils';

/** true = permitido. Contador atómico en Postgres (funciona entre instancias serverless). */
export async function allow(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const { data, error } = await adminDb().rpc('hit_rate_limit', {
    p_key: key, p_limit: limit, p_window_seconds: windowSeconds,
  });
  if (error) {
    safeLog('rate_limit', { error: error.message });
    return true; // si falla el contador no bloqueamos reservas legítimas; la BD sigue protegiendo la integridad
  }
  return data === true;
}

export function clientIp(headers: Headers): string {
  return headers.get('x-forwarded-for')?.split(',')[0]?.trim() || headers.get('x-real-ip') || 'unknown';
}
