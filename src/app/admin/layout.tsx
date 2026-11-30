import type { Metadata } from 'next';
import { MobileNav, Sidebar } from '@/components/admin/nav';
import { RealtimeRefresh } from '@/components/admin/realtime';
import { requireAdmin } from '@/lib/auth';
import { loadAdminSettings } from '@/lib/data/admin';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: { default: 'Panel', template: '%s · Panel' },
  robots: { index: false, follow: false },
  manifest: '/manifest-admin.webmanifest',
  appleWebApp: { capable: true, title: 'Panel', statusBarStyle: 'black-translucent' },
};

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, sb } = await requireAdmin();
  const { settings } = await loadAdminSettings(sb);
  return (
    <div className="flex min-h-dvh">
      <Sidebar shopName={settings.name} email={user.email ?? ''} />
      <div className="min-w-0 flex-1 pb-24 pt-[env(safe-area-inset-top)] md:pb-0">{children}</div>
      <MobileNav />
      <RealtimeRefresh />
    </div>
  );
}
