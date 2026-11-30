'use client';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

const pad = (n: number) => String(n).padStart(2, '0');

export function MonthPicker({ year, month, available, selected, today, loading, canPrev, canNext, onSelect, onPrev, onNext }: {
  year: number; month: number; available: Set<string>; selected: string | null; today: string; loading: boolean;
  canPrev: boolean; canNext: boolean; onSelect: (date: string) => void; onPrev: () => void; onNext: () => void;
}) {
  const offset = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7; // lunes primero
  const total = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const title = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)));

  return (
    <div className="w-full max-w-[22rem]" aria-busy={loading}>
      <div className="mb-3 flex items-center justify-between">
        <button type="button" onClick={onPrev} disabled={!canPrev} aria-label="Mes anterior" className="rounded p-1.5 text-white/70 hover:text-gold disabled:opacity-25"><ChevronLeft className="size-5" /></button>
        <p className="font-display text-xl capitalize">{title}</p>
        <button type="button" onClick={onNext} disabled={!canNext} aria-label="Mes siguiente" className="rounded p-1.5 text-white/70 hover:text-gold disabled:opacity-25"><ChevronRight className="size-5" /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs text-mute" aria-hidden>
        {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => <span key={d} className="py-1">{d}</span>)}
      </div>
      <div className={cn('grid grid-cols-7 gap-1 transition-opacity', loading && 'opacity-40')}>
        {Array.from({ length: offset }, (_, i) => <span key={`b${i}`} />)}
        {Array.from({ length: total }, (_, i) => {
          const date = `${year}-${pad(month)}-${pad(i + 1)}`;
          const enabled = available.has(date);
          const isSelected = selected === date;
          return (
            <button key={date} type="button" disabled={!enabled} onClick={() => onSelect(date)} aria-pressed={isSelected}
              aria-label={new Intl.DateTimeFormat('es-ES', { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`))}
              className={cn('relative aspect-square rounded-[3px] text-sm tabular-nums transition-colors',
                isSelected ? 'bg-gold font-semibold text-carbon' : enabled ? 'text-white hover:bg-white/8 hover:text-gold' : 'text-white/20',
                date === today && !isSelected && 'after:absolute after:bottom-1 after:left-1/2 after:size-1 after:-translate-x-1/2 after:rounded-full after:bg-gold')}>
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}
