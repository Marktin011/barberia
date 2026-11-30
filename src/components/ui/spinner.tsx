import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export const Spinner = ({ className }: { className?: string }) => (
  <Loader2 aria-hidden className={cn('size-4 animate-spin', className)} />
);
