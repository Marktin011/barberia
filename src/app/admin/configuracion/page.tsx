import { Check, X } from 'lucide-react';
import type { Metadata } from 'next';
import { saveBusinessAction, saveEmailAction, saveRulesAction, saveWhatsAppAction } from '@/app/admin/actions';
import { ActionForm, FieldError, TextField } from '@/components/admin/forms/action-form';
import { HoursForm } from '@/components/admin/forms/hours-form';
import { BlockList, GoogleControls, TestEmailButton, TestWhatsAppButton } from '@/components/admin/forms/integration-controls';
import { PageHeader } from '@/components/admin/page-header';
import { requireAdmin } from '@/lib/auth';
import { loadAdminSettings } from '@/lib/data/admin';
import { env, isEmailConfigured, isEncryptionConfigured, isGoogleConfigured, isSmtpConfigured, isWhatsAppConfigured } from '@/lib/env';
import { getConnection } from '@/lib/google/connection';
import { formatDateTime, todayIn } from '@/lib/time';
import { TEMPLATES, TEMPLATE_LANGUAGE } from '@/lib/whatsapp/templates';
import type { AvailabilityBlock } from '@/types/db';

export const metadata: Metadata = { title: 'Ajustes' };

const GOOGLE_MESSAGES: Record<string, string> = {
  denied: 'Cancelaste la autorización en Google.', state: 'La sesión de conexión caducó. Inténtalo de nuevo.',
  code: 'Google no devolvió el código de autorización.', no_refresh: 'Google no entregó acceso permanente. Revoca el acceso en tu cuenta de Google y vuelve a conectar.',
  scope: 'Debes aceptar el permiso de Calendar para poder sincronizar. Vuelve a conectar y deja marcada esa casilla.',
  exchange: 'No se pudo completar la conexión con Google. Revisa GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET y la URI de redirección.',
  not_configured: 'Faltan GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET o TOKEN_ENCRYPTION_KEY en las variables de entorno.', google_error: 'Google devolvió un error.',
};
const KIND_LABEL = { break: 'Descanso', vacation: 'Vacaciones', blocked: 'No disponible' } as const;
const TIMEZONES = ['Europe/Madrid', 'Atlantic/Canary', 'Europe/Lisbon', 'Europe/London', 'Europe/Paris', 'Europe/Rome', 'America/Mexico_City', 'America/Bogota', 'America/Argentina/Buenos_Aires', 'America/Santiago'];

const Check1 = ({ ok, label }: { ok: boolean; label: string }) => (
  <li className={`flex items-center gap-2 font-mono text-xs ${ok ? 'text-ok' : 'text-bad'}`}>{ok ? <Check className="size-3.5" /> : <X className="size-3.5" />} {label}</li>
);
const Section = ({ id, title, intro, children }: { id: string; title: string; intro?: string; children: React.ReactNode }) => (
  <section id={id} className="panel scroll-mt-6 p-5 sm:p-7">
    <h2 className="text-3xl">{title}</h2>
    {intro && <p className="mt-1 max-w-2xl text-sm text-white/60">{intro}</p>}
    <div className="mt-5">{children}</div>
  </section>
);

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ google?: string; reason?: string }> }) {
  const { sb } = await requireAdmin();
  const sp = await searchParams;
  const { settings: s, hours } = await loadAdminSettings(sb);
  const conn = await getConnection(); // contiene tokens cifrados: solo se extraen campos seguros
  const { data: blockRows } = await sb.from('availability_blocks').select('*').gte('end_at', new Date().toISOString()).order('start_at').limit(50);
  const tz = s.timezone;
  const blocks = ((blockRows ?? []) as AvailabilityBlock[]).map((b) => ({
    id: b.id, kind: b.kind, title: b.title, label: KIND_LABEL[b.kind], when: `${formatDateTime(b.start_at, tz)} → ${formatDateTime(b.end_at, tz)}`,
  }));
  const w = env.whatsapp;
  const appUrl = env.appUrl;

  return (
    <div className="p-5 sm:p-8">
      <PageHeader title="Ajustes" subtitle="Negocio, horario, reservas e integraciones." />
      <nav aria-label="Secciones" className="mb-8 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {[['negocio', 'Negocio'], ['horario', 'Horario'], ['reservas', 'Reservas'], ['descansos', 'Descansos y vacaciones'], ['google', 'Google Calendar'], ['correo', 'Correo'], ['whatsapp', 'WhatsApp']].map(([id, label]) => (
          <a key={id} href={`#${id}`} className="text-white/65 hover:text-gold">{label}</a>
        ))}
      </nav>

      <div className="max-w-4xl space-y-8">
        <Section id="negocio" title="Negocio" intro="Lo que ven tus clientes en la web pública.">
          <ActionForm action={saveBusinessAction} className="grid gap-4 sm:grid-cols-2">
            <>
              <TextField name="name" label="Nombre de la barbería" defaultValue={s.name} required maxLength={80} />
              <TextField name="tagline" label="Eslogan" defaultValue={s.tagline} maxLength={160} />
              <label className="block sm:col-span-2"><span className="label">Presentación</span><textarea name="description" defaultValue={s.description} rows={3} maxLength={1200} className="field" /></label>
              <TextField name="address" label="Dirección" defaultValue={s.address} />
              <TextField name="phone" label="Teléfono público" defaultValue={s.phone} />
              <TextField name="instagram" label="Instagram" defaultValue={s.instagram} placeholder="@tubarberia" />
              <TextField name="logo_url" label="URL del logotipo" defaultValue={s.logo_url} placeholder="https://…" help="Vacío = se muestra la inicial del nombre." />
              <TextField name="privacy_url" label="URL de tu política de privacidad" defaultValue={s.privacy_url} help="Vacío = se usa la plantilla incluida (/privacidad)." />
              <label className="block"><span className="label">Zona horaria</span>
                <select name="timezone" defaultValue={s.timezone} className="field">{[...new Set([s.timezone, ...TIMEZONES])].map((z) => <option key={z}>{z}</option>)}</select>
                <FieldError name="timezone" /></label>
            </>
          </ActionForm>
        </Section>

        <Section id="horario" title="Horario de apertura" intro="Desmarca los días de descanso semanal. Añade un segundo tramo para el horario partido (el hueco del mediodía no será reservable).">
          <HoursForm hours={hours} />
        </Section>

        <Section id="reservas" title="Reglas de reserva">
          <ActionForm action={saveRulesAction} className="grid gap-4 sm:grid-cols-2">
            <>
              <label className="block"><span className="label">Intervalo entre horas disponibles</span>
                <select name="slot_interval_minutes" defaultValue={s.slot_interval_minutes} className="field">{[5, 10, 15, 20, 30, 60].map((n) => <option key={n} value={n}>{n} minutos</option>)}</select></label>
              <TextField name="min_notice_hours" type="number" step="0.5" min={0} max={168} label="Antelación mínima (horas)" defaultValue={s.min_notice_minutes / 60} />
              <TextField name="max_advance_days" type="number" min={1} max={365} label="Reservar con hasta (días)" defaultValue={s.max_advance_days} />
              <TextField name="cancel_notice_hours" type="number" min={0} max={168} label="Cancelación online hasta (horas antes)" defaultValue={s.cancel_notice_hours} />
              <TextField name="max_active_bookings" type="number" min={1} max={20} label="Citas futuras máximas por teléfono" defaultValue={s.max_active_bookings} help="Protege contra reservas fraudulentas." />
            </>
          </ActionForm>
        </Section>

        <Section id="descansos" title="Descansos y vacaciones" intro="Bloquea días u horas concretas. También puedes hacerlo desde el calendario con «Bloquear».">
          <BlockList blocks={blocks} today={todayIn(tz)} />
        </Section>

        <Section id="google" title="Google Calendar" intro="Las reservas se crean, mueven y cancelan en tu calendario, y lo que ocupes en Google bloquea la web.">
          {sp.google === 'connected' && <p className="mb-4 rounded border border-ok/40 px-4 py-2.5 text-sm text-ok">Conectado correctamente. Se está sincronizando tu calendario.</p>}
          {sp.google === 'error' && <p role="alert" className="mb-4 rounded border border-bad/40 px-4 py-2.5 text-sm text-bad">{GOOGLE_MESSAGES[sp.reason ?? ''] ?? 'No se pudo conectar con Google.'}</p>}
          {!isGoogleConfigured() ? (
            <>
              <p className="text-sm text-white/70">Esta función necesita credenciales de Google Cloud (guía en el README, sección 3).</p>
              <ul className="mt-3 space-y-1"><Check1 ok={Boolean(env.google.clientId)} label="GOOGLE_CLIENT_ID" /><Check1 ok={Boolean(env.google.clientSecret)} label="GOOGLE_CLIENT_SECRET" /><Check1 ok={isEncryptionConfigured()} label="TOKEN_ENCRYPTION_KEY" /></ul>
            </>
          ) : (
            <>
              {conn ? (
                <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
                  <div><dt className="text-mute">Cuenta</dt><dd>{conn.account_email || '—'}</dd></div>
                  <div><dt className="text-mute">Estado</dt><dd className={conn.status === 'active' ? 'text-ok' : 'text-bad'}>{conn.status === 'active' ? 'Activa' : conn.status === 'revoked' ? 'Acceso revocado: reconecta' : 'Con errores'}</dd></div>
                  <div><dt className="text-mute">Última sincronización</dt><dd>{conn.last_sync_at ? formatDateTime(conn.last_sync_at, tz) : 'Pendiente'}</dd></div>
                  <div><dt className="text-mute">Avisos en tiempo real</dt><dd>{conn.watch_expires_at && !conn.watch_error ? `Activos hasta ${formatDateTime(conn.watch_expires_at, tz)}` : 'No activos: se sincroniza por sondeo periódico'}</dd></div>
                  {conn.watch_error && <div className="sm:col-span-2"><dt className="text-mute">Aviso</dt><dd className="text-warn">{conn.watch_error}</dd></div>}
                  {conn.last_error && <div className="sm:col-span-2"><dt className="text-mute">Último error</dt><dd className="text-bad">{conn.last_error}</dd></div>}
                </dl>
              ) : <p className="text-sm text-white/70">Todavía no hay ninguna cuenta conectada.</p>}
              <GoogleControls connected={Boolean(conn)} needsReconnect={Boolean(conn && conn.status !== 'active')} />
            </>
          )}
        </Section>

        <Section id="correo" title="Correo electrónico" intro="Confirmación, recordatorio 24 horas antes y avisos de cancelación por correo. Gratis con una cuenta de Gmail (SMTP) o con Resend.">
          <div className="grid gap-6 sm:grid-cols-2">
            <div>
              <p className="mb-2 text-sm text-mute">Credenciales (variables de entorno)</p>
              {isSmtpConfigured()
                ? <ul className="space-y-1"><Check1 ok label="SMTP (Gmail u otro): configurado" /></ul>
                : <ul className="space-y-1"><Check1 ok={Boolean(env.smtp.host)} label="SMTP_HOST" /><Check1 ok={Boolean(env.smtp.user)} label="SMTP_USER" /><Check1 ok={Boolean(env.smtp.pass)} label="SMTP_PASS" /><Check1 ok={Boolean(env.resend.apiKey)} label="o bien RESEND_API_KEY" /></ul>}
              <p className="mt-3 text-xs text-mute">Con Gmail no hace falta dominio. Con Resend, sin dominio verificado los correos solo llegan a tu propia cuenta.</p>
              <div className="mt-4"><TestEmailButton /></div>
            </div>
            <ActionForm action={saveEmailAction} className="space-y-4">
              <>
                {([['email_enabled', 'Activar el envío de correos', s.email_enabled], ['email_send_reminders', 'Recordatorio al cliente 24 h antes', s.email_send_reminders], ['email_notify_barber', 'Avisarme de nuevas reservas y cancelaciones', s.email_notify_barber]] as const).map(([name, label, value]) => (
                  <label key={name} className="flex items-center gap-3 text-sm"><input type="checkbox" name={name} defaultChecked={value} className="size-4 accent-[#c5a15a]" /> {label}</label>
                ))}
                <TextField name="barber_email" label="Tu correo (avisos al barbero y respuestas de clientes)" type="email" defaultValue={s.barber_email} placeholder="barbero@correo.com" />
              </>
            </ActionForm>
          </div>
        </Section>

        <Section id="whatsapp" title="WhatsApp" intro="Confirmación, recordatorio 24 horas antes y avisos de cancelación, con la API oficial (Cloud API).">
          <div className="grid gap-6 sm:grid-cols-2">
            <div>
              <p className="mb-2 text-sm text-mute">Credenciales (variables de entorno)</p>
              <ul className="space-y-1"><Check1 ok={Boolean(w.accessToken)} label="WHATSAPP_ACCESS_TOKEN" /><Check1 ok={Boolean(w.phoneNumberId)} label="WHATSAPP_PHONE_NUMBER_ID" />
                <Check1 ok={Boolean(w.appSecret)} label="WHATSAPP_APP_SECRET" /><Check1 ok={Boolean(w.verifyToken)} label="WHATSAPP_VERIFY_TOKEN" /></ul>
              <p className="mt-3 text-xs text-mute">Webhook en Meta: <code className="break-all text-white/80">{appUrl}/api/webhooks/whatsapp</code></p>
              <div className="mt-4"><TestWhatsAppButton /></div>
              {!isWhatsAppConfigured() && <p className="mt-3 text-xs text-warn">Sin credenciales los mensajes se quedan en cola y no se envían.</p>}
            </div>
            <ActionForm action={saveWhatsAppAction} className="space-y-4">
              <>
                {([['whatsapp_enabled', 'Activar envío de mensajes', s.whatsapp_enabled], ['whatsapp_send_reminders', 'Recordatorio al cliente 24 h antes', s.whatsapp_send_reminders], ['whatsapp_notify_barber', 'Avisarme de nuevas reservas y cancelaciones', s.whatsapp_notify_barber]] as const).map(([name, label, value]) => (
                  <label key={name} className="flex items-center gap-3 text-sm"><input type="checkbox" name={name} defaultChecked={value} className="size-4 accent-[#c5a15a]" /> {label}</label>
                ))}
                <TextField name="barber_phone" label="Tu móvil (avisos al barbero)" type="tel" defaultValue={s.barber_phone} placeholder="+34 612 345 678" />
              </>
            </ActionForm>
          </div>

          <details className="mt-8 rounded border border-white/10 p-4 text-sm">
            <summary className="cursor-pointer text-gold">Plantillas que debes crear y aprobar en Meta (idioma «{TEMPLATE_LANGUAGE}»)</summary>
            <p className="mt-3 text-white/60">WhatsApp exige plantillas aprobadas para escribir primero a un cliente. Crea estas 5 en WhatsApp Manager con el nombre y el texto exactos (categoría Utilidad).</p>
            <div className="mt-4 space-y-5">
              {Object.values(TEMPLATES).map((t) => (
                <div key={t.name}>
                  <p className="font-mono text-xs text-gold">{t.name}</p>
                  <p className="mt-1 whitespace-pre-wrap text-white/85">{t.body}</p>
                  <p className="mt-1 text-xs text-mute">Ejemplos: {t.example.join(' · ')}</p>
                  {t.button && <p className="mt-1 text-xs text-mute">Botón «Visitar sitio web» con URL dinámica: <code className="text-white/80">{appUrl}{t.button.path}</code> · texto «{t.button.text}»</p>}
                </div>
              ))}
            </div>
          </details>
        </Section>
      </div>
    </div>
  );
}
