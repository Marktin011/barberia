'use client';
import { CalendarDays, LayoutDashboard, LogOut, MessageSquare, Scissors, Settings, Users } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { InstallButton } from '@/components/pwa/pwa';
import { signOutAction } from '@/app/login/actions';
import { cn } from '@/lib/utils';

const ITEMS = [
  { href: '/admin', label: 'Resumen', icon: LayoutDashboard, exact: true },
  { href: '/admin/calendario', label: 'Calendario', icon: CalendarDays },
  { href: '/admin/clientes', label: 'Clientes', icon: Users },
  { href: '/admin/servicios', label: 'Servicios', icon: Scissors },
  { href: '/admin/mensajes', label: 'Mensajes', icon: MessageSquare },
  { href: '/admin/configuracion', label: 'Ajustes', icon: Settings },
];

const useActive = () => {
  const path = usePathname();
  return (href: string, exact?: boolean) => (exact ? path === href : path === href || path.startsWith(`${href}/`));
};

export function Sidebar({ shopName, email }: { shopName: string; email: string }) {
  const active = useActive();
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-white/10 bg-carbon-2 md:flex">
      <div className="border-b border-white/10 px-5 py-5">
        <p className="font-display text-xl leading-tight">{shopName}</p>
        <p className="mt-0.5 text-xs text-mute">Panel de gestión</p>
      </div>
      <nav className="flex-1 space-y-0.5 p-3" aria-label="Principal">
        {ITEMS.map(({ href, label, icon: Icon, exact }) => (
          <Link key={href} href={href} aria-current={active(href, exact) ? 'page' : undefined}
            className={cn('flex items-center gap-3 rounded-[3px] border-l-2 px-3 py-2 text-sm transition-colors',
              active(href, exact) ? 'border-gold bg-white/[0.04] text-gold' : 'border-transparent text-white/70 hover:bg-white/[0.03] hover:text-white')}>
            <Icon className="size-4" /> {label}
          </Link>
        ))}
      </nav>
      <div className="space-y-3 border-t border-white/10 p-4">
        <InstallButton className="btn btn-line btn-sm w-full" />
        <p className="truncate text-xs text-mute" title={email}>{email}</p>
        <form action={signOutAction}><button className="flex items-center gap-2 text-sm text-white/60 hover:text-white"><LogOut className="size-4" /> Cerrar sesión</button></form>
      </div>
    </aside>
  );
}

export function MobileNav() {
  const active = useActive();
  return (
    <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-white/10 bg-carbon-2/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      {ITEMS.map(({ href, label, icon: Icon, exact }) => (
        <Link key={href} href={href} aria-current={active(href, exact) ? 'page' : undefined}
          className={cn('flex flex-col items-center gap-1 py-2.5 text-[10px]', active(href, exact) ? 'text-gold' : 'text-white/55')}>
          <Icon className="size-5" /> {label}
        </Link>
      ))}
    </nav>
  );
}
