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
  get turnstileSecret() { return process.env.TURNSTILE_SECRET_KEY ?? ''; },
};

export const isSupabaseConfigured = () =>
  Boolean(env.supabaseUrl && env.supabasePublishableKey && env.supabaseSecretKey);
export const isEncryptionConfigured = () => Buffer.from(process.env.TOKEN_ENCRYPTION_KEY ?? '', 'base64').length === 32;
export const isGoogleConfigured = () => Boolean(env.google.clientId && env.google.clientSecret && isEncryptionConfigured());
export const isWhatsAppConfigured = () => Boolean(env.whatsapp.accessToken && env.whatsapp.phoneNumberId);
