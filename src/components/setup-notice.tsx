import { env, isEncryptionConfigured } from '@/lib/env';

/** Pantalla de ayuda cuando faltan variables de entorno o migraciones (solo muestra NOMBRES, nunca valores). */
export function SetupNotice({ detail }: { detail?: string }) {
  const checks: [string, boolean][] = [
    ['NEXT_PUBLIC_SUPABASE_URL', Boolean(env.supabaseUrl)],
    ['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', Boolean(env.supabasePublishableKey)],
    ['SUPABASE_SECRET_KEY', Boolean(env.supabaseSecretKey)],
    ['TOKEN_ENCRYPTION_KEY', isEncryptionConfigured()],
  ];
  return (
    <main className="mx-auto grid min-h-dvh max-w-xl content-center px-6 py-16">
      <h1 className="text-4xl">Falta configurar la aplicación</h1>
      <p className="mt-4 text-white/70">
        La web está desplegada, pero todavía no tiene conexión con la base de datos. Sigue la guía del README (secciones 1 y 2)
        y vuelve a desplegar.
      </p>
      <ul className="mt-6 space-y-2 font-mono text-sm">
        {checks.map(([name, ok]) => (
          <li key={name} className={ok ? 'text-ok' : 'text-bad'}>{ok ? '✓' : '✗'} {name}</li>
        ))}
      </ul>
      {detail && <p className="mt-6 text-sm text-mute">Detalle técnico: {detail}</p>}
    </main>
  );
}
