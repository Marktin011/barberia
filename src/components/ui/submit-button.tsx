'use client';
import { useFormStatus } from 'react-dom';
import { cn } from '@/lib/utils';
import { Spinner } from './spinner';

export function SubmitButton({ children, className, pendingText }: { children: React.ReactNode; className?: string; pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={cn('btn btn-gold', className)}>
      {pending && <Spinner />}
      {pending && pendingText ? pendingText : children}
    </button>
  );
}
