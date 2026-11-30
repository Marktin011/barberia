import type { Metadata } from 'next';
import { LoginForm } from '@/components/auth/login-form';
import { SetupNotice } from '@/components/setup-notice';
import { isSupabaseConfigured } from '@/lib/env';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Acceso al panel', robots: { index: false, follow: false }, manifest: '/manifest-admin.webmanifest' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (!isSupabaseConfigured()) return <SetupNotice />;
  const { next } = await searchParams;
  return (
    <main className="mx-auto grid min-h-dvh max-w-sm content-center px-6 py-16">
      <div className="mb-2 h-14 w-1 bg-gold" aria-hidden />
      <h1 className="text-4xl">Panel de la barbería</h1>
      <p className="mt-2 text-white/60">Acceso solo para el barbero.</p>
      <LoginForm next={next ?? '/admin'} />
    </main>
  );
}
