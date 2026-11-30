import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backoffMs } from '@/lib/notifications/queue';
import { classifyError, sendTemplate, verifyMetaSignature } from '@/lib/whatsapp/client';
import { cleanParam, renderMessage, TEMPLATES } from '@/lib/whatsapp/templates';

const ctx = {
  shopName: 'Barbería Norte', customerFirstName: 'Marcos', customerFullName: 'Marcos Pérez', customerPhoneE164: '+34612345678',
  serviceName: 'Corte clásico', startAt: '2026-11-27T16:30:00Z', timezone: 'Europe/Madrid', cancelToken: 'tok_abc',
};

describe('firma de webhooks de Meta', () => {
  const secret = 'app-secret';
  const body = '{"object":"whatsapp_business_account","entry":[]}';
  const sig = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  it('acepta una firma válida', () => expect(verifyMetaSignature(body, sig, secret)).toBe(true));
  it('rechaza cuerpo modificado, firma ajena, cabecera ausente o esquema distinto', () => {
    expect(verifyMetaSignature(body + ' ', sig, secret)).toBe(false);
    expect(verifyMetaSignature(body, sig, 'otro-secreto')).toBe(false);
    expect(verifyMetaSignature(body, null, secret)).toBe(false);
    expect(verifyMetaSignature(body, sig.replace('sha256', 'sha1'), secret)).toBe(false);
    expect(verifyMetaSignature(body, sig, '')).toBe(false);
  });
});

describe('plantillas', () => {
  it('el recordatorio usa el texto acordado con el cliente', () => {
    expect(TEMPLATES.booking_reminder.body).toBe('Hola, {{1}}. Te recordamos que mañana tienes una cita en {{2}} a las {{3}} para {{4}}. ¡Te esperamos!');
  });
  it('renderiza variables en orden y hora local del negocio', () => {
    const m = renderMessage('booking_reminder', ctx);
    expect(m.template).toBe('recordatorio_cita');
    expect(m.body).toEqual(['Marcos', 'Barbería Norte', '17:30', 'Corte clásico']);
    expect(m.buttonUrlParam).toBe('tok_abc');
    const c = renderMessage('booking_confirmation', ctx);
    expect(c.body).toEqual(['Marcos', 'Barbería Norte', 'Corte clásico', 'viernes 27 de noviembre', '17:30']);
  });
  it('los avisos al barbero llevan nombre completo y teléfono, y no llevan botón', () => {
    const m = renderMessage('barber_new_booking', ctx);
    expect(m.body[0]).toBe('Marcos Pérez');
    expect(m.body[1]).toContain('612');
    expect(m.buttonUrlParam).toBeUndefined();
    expect(renderMessage('barber_cancellation', ctx).template).toBe('aviso_cita_cancelada');
  });
  it('cada plantilla declara tantos ejemplos como variables', () => {
    for (const t of Object.values(TEMPLATES)) {
      const vars = new Set(t.body.match(/\{\{\d+\}\}/g));
      expect(t.example).toHaveLength(vars.size);
    }
  });
  it('sanea parámetros (WhatsApp rechaza vacíos, saltos de línea y espacios repetidos)', () => {
    expect(cleanParam('')).toBe('—');
    expect(cleanParam('  a\n\nb\t c   d ')).toBe('a b c d');
    expect(cleanParam('x'.repeat(500))).toHaveLength(120);
  });
});

describe('clasificación de errores y reintentos', () => {
  it('reintenta límites de tasa y errores del servidor', () => {
    expect(classifyError(400, { code: 130429 }).retryable).toBe(true);
    expect(classifyError(500).retryable).toBe(true);
    expect(classifyError(429).retryable).toBe(true);
  });
  it('no reintenta errores permanentes (número inválido, plantilla inexistente, token caducado)', () => {
    expect(classifyError(400, { code: 131026 }).retryable).toBe(false);
    expect(classifyError(404, { code: 132001 }).retryable).toBe(false);
    expect(classifyError(401, { code: 190 }).retryable).toBe(false);
  });
  it('espera creciente entre reintentos', () => {
    expect([1, 2, 3, 4, 5, 9].map(backoffMs)).toEqual([60_000, 300_000, 900_000, 3_600_000, 21_600_000, 21_600_000]);
  });
});

describe('sendTemplate', () => {
  beforeEach(() => {
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'tok');
    vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', '123456');
    vi.stubEnv('WHATSAPP_API_VERSION', 'v23.0');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('envía la plantilla con cuerpo y botón de URL dinámica', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ messages: [{ id: 'wamid.X' }] }), { status: 200 }));
    const r = await sendTemplate({ to: '34612345678', template: 'recordatorio_cita', language: 'es', body: ['Marcos', 'Shop'], buttonUrlParam: 'tok_abc' }, fetchMock as unknown as typeof fetch);
    expect(r).toEqual({ ok: true, messageId: 'wamid.X' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://graph.facebook.com/v23.0/123456/messages');
    expect(init.headers.Authorization).toBe('Bearer tok');
    const payload = JSON.parse(init.body);
    expect(payload).toMatchObject({ messaging_product: 'whatsapp', to: '34612345678', type: 'template', template: { name: 'recordatorio_cita', language: { code: 'es' } } });
    expect(payload.template.components).toEqual([
      { type: 'body', parameters: [{ type: 'text', text: 'Marcos' }, { type: 'text', text: 'Shop' }] },
      { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: 'tok_abc' }] },
    ]);
  });
  it('devuelve un error permanente cuando Meta rechaza la plantilla', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: 132001, message: 'Template name does not exist' } }), { status: 404 }));
    const r = await sendTemplate({ to: '34600000000', template: 'x', language: 'es', body: [] }, fetchMock as unknown as typeof fetch);
    expect(r).toMatchObject({ ok: false, retryable: false, code: '132001' });
  });
  it('marca como reintentable un fallo de red', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('ECONNRESET'));
    const r = await sendTemplate({ to: '34600000000', template: 'x', language: 'es', body: [] }, fetchMock as unknown as typeof fetch);
    expect(r).toMatchObject({ ok: false, retryable: true, code: 'network' });
  });
});
