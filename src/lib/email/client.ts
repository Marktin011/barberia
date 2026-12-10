import 'server-only';
import nodemailer from 'nodemailer';
import { env, isSmtpConfigured } from '@/lib/env';
import { errorMessage } from '@/lib/utils';

export interface EmailMessage { fromName?: string; to: string; subject: string; html: string; text: string; replyTo?: string; idempotencyKey?: string }
export type EmailResult = { ok: true; id: string } | { ok: false; retryable: boolean; code: string; message: string };

/** 429 (límite) y 5xx se reintentan; el resto (dominio sin verificar, correo inválido…) son permanentes. */
export function classifyEmailError(status: number, body?: { name?: string; message?: string }) {
  return { retryable: status >= 500 || status === 429, code: body?.name ?? String(status), message: (body?.message ?? `HTTP ${status}`).slice(0, 300) };
}

/** Envío con la API HTTP de Resend. `Idempotency-Key` evita duplicados si se reintenta tras perder la respuesta. */
export async function sendViaResend(msg: EmailMessage, fetchImpl: typeof fetch = fetch): Promise<EmailResult> {
  const { apiKey, apiUrl } = env.resend;
  try {
    const res = await fetchImpl(`${apiUrl}/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json',
        ...(msg.idempotencyKey ? { 'Idempotency-Key': msg.idempotencyKey } : {}),
      },
      body: JSON.stringify({ from: env.emailFrom, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, ...(msg.replyTo ? { reply_to: msg.replyTo } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => ({}))) as { id?: string; name?: string; message?: string };
    if (res.ok && json.id) return { ok: true, id: json.id };
    return { ok: false, ...classifyEmailError(res.status, json) };
  } catch (e) {
    return { ok: false, retryable: true, code: 'network', message: errorMessage(e).slice(0, 300) };
  }
}

const NETWORK_CODES = new Set(['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'ECONNRESET', 'ECONNREFUSED', 'EDNS', 'EAI_AGAIN']);

/** Envío por SMTP (Gmail u otro). Errores de red y respuestas 4xx se reintentan; autenticación y 5xx no. */
export async function sendViaSmtp(msg: EmailMessage): Promise<EmailResult> {
  const { host, port, user, pass, secure } = env.smtp;
  try {
    const transport = nodemailer.createTransport({
      host, port, secure, ...(user ? { auth: { user, pass } } : {}),
      connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
    });
    const info = await transport.sendMail({
      from: !process.env.EMAIL_FROM && msg.fromName && user ? { name: msg.fromName, address: user } : env.emailFrom,
      to: msg.to, subject: msg.subject, html: msg.html, text: msg.text, ...(msg.replyTo ? { replyTo: msg.replyTo } : {}),
    });
    return { ok: true, id: info.messageId };
  } catch (e) {
    const err = e as { code?: string; responseCode?: number };
    const temporary = NETWORK_CODES.has(err.code ?? '') || (err.responseCode !== undefined && err.responseCode >= 400 && err.responseCode < 500);
    return { ok: false, retryable: temporary, code: err.code ?? String(err.responseCode ?? 'smtp'), message: errorMessage(e).slice(0, 300) };
  }
}

/** Usa SMTP si está configurado (Gmail, gratis); si no, Resend. */
export function sendEmail(msg: EmailMessage, fetchImpl: typeof fetch = fetch): Promise<EmailResult> {
  return isSmtpConfigured() ? sendViaSmtp(msg) : sendViaResend(msg, fetchImpl);
}
