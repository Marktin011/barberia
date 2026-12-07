import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { classifyEmailError, sendEmail } from '@/lib/email/client';
import { esc, renderEmail, type EmailContext } from '@/lib/email/templates';

const ctx: EmailContext = {
  shopName: 'Barbería Norte', customerName: 'Marcos Pérez', customerFirstName: 'Marcos', customerPhone: '+34 612 34 56 78',
  serviceName: 'Corte de pelo', startAt: '2026-11-27T16:30:00Z', timezone: 'Europe/Madrid',
  shopAddress: 'Calle Real 12', cancelUrl: 'https://x.test/cita/tok', panelUrl: 'https://x.test/admin/calendario', siteUrl: 'https://x.test',
};

describe('plantillas de correo', () => {
  it('el recordatorio usa el texto acordado y el enlace de cancelación', () => {
    const m = renderEmail('booking_reminder', ctx);
    expect(m.text).toContain('Hola, Marcos. Te recordamos que mañana tienes una cita en Barbería Norte a las 17:30 para Corte de pelo. ¡Te esperamos!');
    expect(m.text).toContain('https://x.test/cita/tok');
    expect(m.subject).toBe('Recordatorio: mañana tienes cita en Barbería Norte a las 17:30');
    expect(m.html).toContain('href="https://x.test/cita/tok"');
  });
  it('la confirmación incluye día, hora (zona del negocio) y dirección', () => {
    const m = renderEmail('booking_confirmation', ctx);
    expect(m.subject).toBe('Cita confirmada en Barbería Norte: viernes 27 de noviembre, 17:30');
    expect(m.html).toContain('viernes 27 de noviembre');
    expect(m.html).toContain('Calle Real 12');
  });
  it('los avisos al barbero llevan cliente y teléfono, y enlazan al panel (no al enlace del cliente)', () => {
    const m = renderEmail('barber_new_booking', ctx);
    expect(m.subject).toContain('Marcos Pérez');
    expect(m.text).toContain('Teléfono: +34 612 34 56 78');
    expect(m.html).toContain('/admin/calendario');
    expect(m.html).not.toContain('/cita/tok');
    expect(renderEmail('barber_cancellation', ctx).subject).toMatch(/^Cita cancelada: Marcos Pérez/);
  });
  it('la cancelación al cliente ofrece reservar de nuevo', () => {
    expect(renderEmail('booking_cancelled_customer', ctx).html).toContain('Reservar otra cita');
  });
  it('escapa el HTML de los datos del cliente (evita inyección en el correo del barbero)', () => {
    const m = renderEmail('barber_new_booking', { ...ctx, customerName: '<img src=x onerror=alert(1)>' });
    expect(m.html).not.toContain('<img src=x');
    expect(m.html).toContain('&lt;img src=x');
    expect(esc(`a&b"c<d>`)).toBe('a&amp;b&quot;c&lt;d&gt;');
  });
});

describe('cliente de Resend', () => {
  beforeEach(() => { vi.stubEnv('RESEND_API_KEY', 're_test'); vi.stubEnv('EMAIL_FROM', 'Barbería <citas@tudominio.com>'); });
  afterEach(() => vi.unstubAllEnvs());

  it('envía con la clave, el remitente, reply_to y una clave de idempotencia', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 'em_1' }), { status: 200 }));
    const r = await sendEmail({ to: 'a@b.com', subject: 'S', html: '<p>h</p>', text: 't', replyTo: 'barbero@x.com', idempotencyKey: 'queue-1' }, fetchMock as unknown as typeof fetch);
    expect(r).toEqual({ ok: true, id: 'em_1' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers.Authorization).toBe('Bearer re_test');
    expect(init.headers['Idempotency-Key']).toBe('queue-1');
    expect(JSON.parse(init.body)).toMatchObject({ from: 'Barbería <citas@tudominio.com>', to: ['a@b.com'], subject: 'S', reply_to: 'barbero@x.com' });
  });
  it('un dominio sin verificar es un error permanente (no se reintenta)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ name: 'validation_error', message: 'You can only send testing emails to your own email address' }), { status: 403 }));
    const r = await sendEmail({ to: 'a@b.com', subject: 'S', html: 'h', text: 't' }, fetchMock as unknown as typeof fetch);
    expect(r).toMatchObject({ ok: false, retryable: false, code: 'validation_error' });
  });
  it('reintenta límites de uso, errores del servidor y fallos de red', async () => {
    expect(classifyEmailError(429, { name: 'rate_limit_exceeded' }).retryable).toBe(true);
    expect(classifyEmailError(503).retryable).toBe(true);
    const r = await sendEmail({ to: 'a@b.com', subject: 'S', html: 'h', text: 't' }, vi.fn().mockRejectedValue(new Error('ECONNRESET')) as unknown as typeof fetch);
    expect(r).toMatchObject({ ok: false, retryable: true, code: 'network' });
  });
});
