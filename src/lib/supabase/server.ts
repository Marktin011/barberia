import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { env } from '@/lib/env';

/** Cliente con la sesión del usuario (cookies). Respeta RLS: úsalo para leer datos del panel. */
export async function createSessionClient() {
  const store = await cookies();
  return createServerClient(env.supabaseUrl, env.supabasePublishableKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          /* En Server Components no se pueden escribir cookies; el proxy refresca la sesión. */
        }
      },
    },
  });
}
