import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { isSupabaseConfigured } from '@/lib/env';
import { adminDb } from '@/lib/supabase/admin';
import { createSessionClient } from '@/lib/supabase/server';

/** Usuario autenticado Y presente en admin_users (cualquier otro usuario de Supabase Auth no es administrador). */
export const getAdmin = cache(async () => {
  if (!isSupabaseConfigured()) return null;
  const sb = await createSessionClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) return null;
  // data.user viene de auth.getUser() (validado contra Supabase Auth); la pertenencia se consulta con la clave de servicio.
  const { data: row } = await adminDb().from('admin_users').select('user_id').eq('user_id', data.user.id).maybeSingle();
  return row ? { user: data.user, sb } : null;
});

export async function requireAdmin() {
  const admin = await getAdmin();
  if (!admin) redirect('/login');
  return admin;
}
