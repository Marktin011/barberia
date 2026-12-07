/** Acceso centralizado a variables de entorno. Son getters: nunca fallan al importar (p. ej. en el build). */
export const env = {
  get appUrl() { return (process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').replace(/\/+$/, ''); },
  get supabaseUrl() { return process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''; },
  get supabasePublishableKey() {
    return process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  },
  get supabaseSecretKey() { return process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || ''; },
  get cronSecret() { return process.env.CRON_SECRET ?? ''; },
  get google() {
    return { clientId: process.env.GOOGLE_CLIENT_ID ?? '', clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '' };
  },
  get whatsapp() {
    return {
      accessToken: process.env.WHATSAPP_ACCESS_TOKEN ?? '',
      phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID ?? '',
      businessAccountId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID ?? '',
      appSecret: process.env.WHATSAPP_APP_SECRET ?? '',
      verifyToken: process.env.WHATSAPP_VERIFY_TOKEN ?? '',
      apiVersion: process.env.WHATSAPP_API_VERSION || 'v23.0',
    };
  },
  get resend() {
    return { apiKey: process.env.RESEND_API_KEY ?? '', apiUrl: (process.env.RESEND_API_URL || 'https://api.resend.com').replace(/\/+$/, '') };
  },
  /** Envío por SMTP (p. ej. Gmail con «contraseña de aplicación»): gratis y sin dominio propio. */
  get smtp() {
    const port = Number(process.env.SMTP_PORT || 465);
    return {
      host: process.env.SMTP_HOST ?? '', port, user: process.env.SMTP_USER ?? '', pass: process.env.SMTP_PASS ?? '',
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
    };
  },
  /** Remitente: EMAIL_FROM; si no existe, la propia cuenta SMTP; y como último recurso el remitente de pruebas de Resend. */
  get emailFrom() { return process.env.EMAIL_FROM || process.env.SMTP_USER || 'Reservas <onboarding@resend.dev>'; },
  get turnstileSecret() { return process.env.TURNSTILE_SECRET_KEY ?? ''; },
};

export const isSupabaseConfigured = () =>
  Boolean(env.supabaseUrl && env.supabasePublishableKey && env.supabaseSecretKey);
export const isEncryptionConfigured = () => Buffer.from(process.env.TOKEN_ENCRYPTION_KEY ?? '', 'base64').length === 32;
export const isGoogleConfigured = () => Boolean(env.google.clientId && env.google.clientSecret && isEncryptionConfigured());
export const isSmtpConfigured = () => Boolean(env.smtp.host && env.smtp.user && env.smtp.pass);
export const isEmailConfigured = () => isSmtpConfigured() || Boolean(env.resend.apiKey);
export const isWhatsAppConfigured = () => Boolean(env.whatsapp.accessToken && env.whatsapp.phoneNumberId);
