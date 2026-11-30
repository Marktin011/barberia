'use client';
import { Ban, RefreshCw, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { retryNotificationAction, setCustomerBlockedAction } from '@/app/admin/actions';
import { useAction } from '@/components/admin/use-action';
import { Spinner } from '@/components/ui/spinner';

export function RetryButton({ id }: { id: string }) {
  const { pending, run } = useAction();
  return <button className="btn btn-line btn-sm" disabled={pending} onClick={() => run(() => retryNotificationAction(id))}>{pending ? <Spinner /> : <RefreshCw className="size-3.5" />} Reintentar</button>;
}

export function BlockCustomerButton({ id, blocked }: { id: string; blocked: boolean }) {
  const { pending, run } = useAction();
  return (
    <button className={blocked ? 'btn btn-line btn-sm' : 'btn btn-danger btn-sm'} disabled={pending} onClick={() => run(() => setCustomerBlockedAction(id, !blocked))}>
      {pending ? <Spinner /> : blocked ? <ShieldCheck className="size-3.5" /> : <Ban className="size-3.5" />} {blocked ? 'Desbloquear reservas online' : 'Bloquear reservas online'}
    </button>
  );
}

export const PagerLink = ({ href, children, disabled }: { href: string; children: React.ReactNode; disabled?: boolean }) =>
  disabled ? <span className="btn btn-line btn-sm pointer-events-none opacity-40">{children}</span> : <Link href={href} className="btn btn-line btn-sm">{children}</Link>;
