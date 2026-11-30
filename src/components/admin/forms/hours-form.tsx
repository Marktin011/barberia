'use client';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { saveHoursAction } from '@/app/admin/actions';
import { useAction } from '@/components/admin/use-action';
import { Spinner } from '@/components/ui/spinner';
import { cn, hhmmToMinutes, minutesToHHMM, WEEKDAYS_ES } from '@/lib/utils';

interface Interval { from: string; to: string }
type Days = Record<number, { open: boolean; intervals: Interval[] }>;

export function HoursForm({ hours }: { hours: { weekday: number; opens_min: number; closes_min: number }[] }) {
  const [days, setDays] = useState<Days>(() => Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => {
    const rows = hours.filter((h) => h.weekday === d).sort((a, b) => a.opens_min - b.opens_min);
    return [d, { open: rows.length > 0, intervals: rows.map((r) => ({ from: minutesToHHMM(r.opens_min), to: minutesToHHMM(r.closes_min) })) }];
  })));
  const { pending, error, run } = useAction();

  const patch = (d: number, fn: (cur: Days[number]) => Days[number]) => setDays((all) => ({ ...all, [d]: fn(all[d]!) }));
  const setInterval = (d: number, i: number, key: keyof Interval, value: string) =>
    patch(d, (cur) => ({ ...cur, intervals: cur.intervals.map((it, idx) => (idx === i ? { ...it, [key]: value } : it)) }));

  function save() {
    const rows = Object.entries(days).flatMap(([d, day]) => (day.open ? day.intervals.map((it) => ({
      weekday: Number(d), opens_min: hhmmToMinutes(it.from) ?? -1, closes_min: hhmmToMinutes(it.to) ?? -1,
    })) : []));
    run(() => saveHoursAction(rows));
  }

  return (
    <div>
      <div className="divide-y divide-white/[0.07]">
        {[1, 2, 3, 4, 5, 6, 7].map((d) => {
          const day = days[d]!;
          return (
            <div key={d} className="flex flex-wrap items-start gap-x-6 gap-y-2 py-3">
              <label className="flex w-36 items-center gap-3 pt-1.5 text-sm">
                <input type="checkbox" className="size-4 accent-[#c5a15a]" checked={day.open}
                  onChange={(e) => patch(d, (cur) => ({ open: e.target.checked, intervals: e.target.checked && cur.intervals.length === 0 ? [{ from: '09:30', to: '14:00' }] : cur.intervals }))} />
                <span className={cn(!day.open && 'text-mute')}>{WEEKDAYS_ES[d]}</span>
              </label>
              {day.open ? (
                <div className="space-y-2">
                  {day.intervals.map((it, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <input type="time" aria-label={`${WEEKDAYS_ES[d]} apertura ${i + 1}`} className="field w-28" value={it.from} onChange={(e) => setInterval(d, i, 'from', e.target.value)} />
                      <span className="text-mute">a</span>
                      <input type="time" aria-label={`${WEEKDAYS_ES[d]} cierre ${i + 1}`} className="field w-28" value={it.to} onChange={(e) => setInterval(d, i, 'to', e.target.value)} />
                      <button type="button" aria-label="Quitar tramo" className="p-1.5 text-mute hover:text-bad" onClick={() => patch(d, (cur) => ({ ...cur, intervals: cur.intervals.filter((_, idx) => idx !== i) }))}><X className="size-4" /></button>
                    </div>
                  ))}
                  <button type="button" className="flex items-center gap-1 text-xs text-gold hover:underline" onClick={() => patch(d, (cur) => ({ ...cur, intervals: [...cur.intervals, { from: '16:00', to: '20:00' }] }))}><Plus className="size-3" /> Añadir tramo (horario partido)</button>
                </div>
              ) : <p className="pt-1.5 text-sm text-mute">Cerrado (día de descanso)</p>}
            </div>
          );
        })}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-bad">{error}</p>}
      <div className="mt-4"><button className="btn btn-gold" disabled={pending} onClick={save}>{pending && <Spinner />} Guardar horario</button></div>
    </div>
  );
}
