'use server';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { pepperedHash } from '@/lib/crypto';
import { allow, clientIp } from '@/lib/rate-limit';
import { adminDb } from '@/lib/supabase/admin';
import { createSessionClient } from '@/lib/supabase/server';
import { isSupabaseConfigured } from '@/lib/env';

export interface LoginState { error?: string }

/** Solo se permite volver a rutas internas del panel (evita redirecciones abiertas). */
const safeNext = (value: string) => (/^\/admin(\/[\w\-./?=&]*)?$/.test(value) && !value.includes('//') ? value : '/admin');

export async function signInAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  if (!isSupabaseConfigured()) return { error: 'La aplicación no está configurada todavía.' };
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const password = String(formData.get('password') ?? '');
  if (!email || !password) return { error: 'Introduce tu correo y tu contraseña.' };

  if (!(await allow(`login:${pepperedHash(clientIp(await headers()))}`, 12, 600))) {
    return { error: 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.' };
  }
  const sb = await createSessionClient();
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error || !data.user) return { error: 'Correo o contraseña incorrectos.' };

  // La pertenencia a admin_users se comprueba en el servidor con el ID que acaba de validar Supabase Auth.
  // (Con el cliente de sesión, justo después de iniciar sesión el JWT aún no viaja en la misma petición y RLS devolvería 0 filas.)
  const { data: admin } = await adminDb().from('admin_users').select('user_id').eq('user_id', data.user.id).maybeSingle();
  if (!admin) {
    await sb.auth.signOut();
    return { error: 'Esta cuenta no tiene acceso al panel.' };
  }
  redirect(safeNext(String(formData.get('next') ?? '')));
}

export async function signOutAction() {
  const sb = await createSessionClient();
  await sb.auth.signOut();
  redirect('/login');
}
