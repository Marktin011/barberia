import { BookingError } from '@/lib/booking-service';
import { errorMessage, safeLog } from '@/lib/utils';

export type ActionResult =
  | { ok: true; message: string; warning?: string }
  | { ok: false; message: string; fields?: Record<string, string> };

export const ok = (message: string, warning?: string): ActionResult => ({ ok: true, message, ...(warning ? { warning } : {}) });
export const fail = (message: string, fields?: Record<string, string>): ActionResult => ({ ok: false, message, ...(fields ? { fields } : {}) });

/** Convierte excepciones en resultados que la interfaz puede mostrar. Nunca filtra detalles internos. */
export async function guard(scope: string, fn: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await fn();
  } catch (e) {
    // redirect() de Next lanza una excepción con digest NEXT_REDIRECT que debe propagarse.
    if (e && typeof e === 'object' && 'digest' in e && String((e as { digest: unknown }).digest).startsWith('NEXT_')) throw e;
    if (e instanceof BookingError) return fail(e.message, e.fields);
    safeLog(scope, { error: errorMessage(e).slice(0, 300) });
    return fail('No se pudo completar la operación. Inténtalo de nuevo.');
  }
}
