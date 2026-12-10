import { SMTPServer } from 'smtp-server';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendEmail } from '@/lib/email/client';

let server: SMTPServer;
let received: string[];
let port: number;

async function start(accept: boolean) {
  received = [];
  server = new SMTPServer({
    authOptional: false, allowInsecureAuth: true, disabledCommands: ['STARTTLS'],
    onAuth: (auth, _s, cb) => (accept && auth.username === 'barberia@gmail.com' && auth.password === 'app-password' ? cb(null, { user: 'ok' }) : cb(new Error('Invalid login'))),
    onData: (stream, _s, cb) => { let d = ''; stream.on('data', (c) => (d += c)); stream.on('end', () => { received.push(d); cb(); }); },
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.server.address() as AddressInfo).port;
}
const msg = { to: 'cliente@correo.com', subject: 'Cita confirmada', html: '<p>Hola</p>', text: 'Hola', replyTo: 'barbero@correo.com' };

describe('envío por SMTP (Gmail)', () => {
  beforeEach(() => {
    vi.stubEnv('SMTP_HOST', '127.0.0.1'); vi.stubEnv('SMTP_SECURE', 'false');
    vi.stubEnv('SMTP_USER', 'barberia@gmail.com'); vi.stubEnv('SMTP_PASS', 'app-password'); vi.stubEnv('EMAIL_FROM', 'Barbería Norte <barberia@gmail.com>');
  });
  afterEach(async () => { vi.unstubAllEnvs(); await new Promise((r) => server?.close(() => r(null))); });

  it('entrega el correo con remitente, destinatario, asunto y reply-to', async () => {
    await start(true); vi.stubEnv('SMTP_PORT', String(port));
    const r = await sendEmail(msg);
    expect(r.ok).toBe(true);
    expect(received).toHaveLength(1);
    expect(received[0]).toContain('To: cliente@correo.com');
    expect(received[0]).toContain('Subject: Cita confirmada');
    expect(received[0]).toContain('Reply-To: barbero@correo.com');
    expect(received[0]).toMatch(/From: .*barberia@gmail\.com/);
  });
  it('sin EMAIL_FROM, el remitente muestra el nombre de la barbería junto a la cuenta de Gmail', async () => {
    vi.stubEnv('EMAIL_FROM', '');
    await start(true); vi.stubEnv('SMTP_PORT', String(port));
    expect((await sendEmail({ ...msg, fromName: 'Barberia Norte' })).ok).toBe(true);
    expect(received[0]).toMatch(/From: .*Barberia Norte.*<barberia@gmail\.com>/);
  });
  it('una contraseña incorrecta es un error permanente (no se reintenta)', async () => {
    await start(false); vi.stubEnv('SMTP_PORT', String(port));
    expect(await sendEmail(msg)).toMatchObject({ ok: false, retryable: false, code: 'EAUTH' });
  });
  it('si no hay conexión, el fallo es reintentable', async () => {
    vi.stubEnv('SMTP_PORT', '1'); // puerto cerrado
    expect(await sendEmail(msg)).toMatchObject({ ok: false, retryable: true });
  });
});
