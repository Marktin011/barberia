import 'server-only';
import { env } from '@/lib/env';
import { hmacSha256Hex, safeEqual } from '@/lib/crypto';
import { errorMessage } from '@/lib/utils';

export interface TemplateMessage {
  /** Número en formato internacional sin el signo + */
  to: string;
  template: string;
  language: string;
  body: string[];
  buttonUrlParam?: string;
}
export type SendResult =
  | { ok: true; messageId: string }
  | { ok: false; retryable: boolean; code: string; message: string };

interface MetaError { code?: number; error_subcode?: number; message?: string; error_data?: { details?: string } }

// Errores transitorios documentados por Meta (límites de tasa, servicio no disponible…).
const RETRYABLE_CODES = new Set(['4', '17', '32', '613', '80007', '130429', '131000', '131016', '131048', '131056', '133004']);

export function classifyError(httpStatus: number, error?: MetaError): { retryable: boolean; code: string; message: string } {
  const code = String(error?.code ?? httpStatus);
  const detail = error?.error_data?.details ?? error?.message ?? `HTTP ${httpStatus}`;
  return { retryable: httpStatus >= 500 || httpStatus === 429 || RETRYABLE_CODES.has(code), code, message: detail.slice(0, 300) };
}

export async function sendTemplate(msg: TemplateMessage, fetchImpl: typeof fetch = fetch): Promise<SendResult> {
  const { accessToken, phoneNumberId, apiVersion } = env.whatsapp;
  const components: unknown[] = [];
  if (msg.body.length) components.push({ type: 'body', parameters: msg.body.map((text) => ({ type: 'text', text })) });
  if (msg.buttonUrlParam) {
    components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: msg.buttonUrlParam }] });
  }
  const payload = {
    messaging_product: 'whatsapp', recipient_type: 'individual', to: msg.to, type: 'template',
    template: { name: msg.template, language: { code: msg.language }, components },
  };
  try {
    const res = await fetchImpl(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: MetaError };
    const id = json.messages?.[0]?.id;
    if (res.ok && id) return { ok: true, messageId: id };
    return { ok: false, ...classifyError(res.status, json.error) };
  } catch (e) {
    return { ok: false, retryable: true, code: 'network', message: errorMessage(e).slice(0, 300) };
  }
}

/** Comprueba credenciales y devuelve el número emisor (para el botón «Probar conexión»). */
export async function checkConnection(fetchImpl: typeof fetch = fetch) {
  const { accessToken, phoneNumberId, apiVersion } = env.whatsapp;
  try {
    const res = await fetchImpl(
      `https://graph.facebook.com/${apiVersion}/${phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`,
      { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(8000) },
    );
    const json = (await res.json().catch(() => ({}))) as { display_phone_number?: string; verified_name?: string; quality_rating?: string; error?: MetaError };
    if (!res.ok) return { ok: false as const, message: classifyError(res.status, json.error).message };
    return { ok: true as const, phone: json.display_phone_number ?? '', name: json.verified_name ?? '', quality: json.quality_rating ?? '' };
  } catch (e) {
    return { ok: false as const, message: errorMessage(e) };
  }
}

/** Firma de los webhooks de Meta: cabecera X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(cuerpo, App Secret). */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !appSecret) return false;
  const [scheme, signature] = header.split('=');
  if (scheme !== 'sha256' || !signature) return false;
  return safeEqual(hmacSha256Hex(appSecret, rawBody), signature);
}
