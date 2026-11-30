'use client';
import { ChevronLeft, ChevronRight, Lock, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { STATUS_LABEL, STATUS_STYLE } from '@/components/admin/page-header';
import type { CalBlock, CalBooking, CalExternal, CalView, Segment } from '@/lib/data/admin';
import { cn, minutesToHHMM } from '@/lib/utils';
import type { Customer, Service } from '@/types/db';
import { BlockDetailDialog, BlockDialog, BookingDetailDialog, NewBookingDialog } from './dialogs';

const HOUR_PX = 56;
const VIEWS: { id: CalView; label: string }[] = [{ id: 'day', label: 'Día' }, { id: 'week', label: 'Semana' }, { id: 'month', label: 'Mes' }];

interface Props {
  view: CalView; viewIsDefault: boolean; focus: string; tz: string; title: string; days: string[]; gridStart: number; gridEnd: number;
  openByWeekday: Record<number, { start: number; end: number }[]>; bookings: CalBooking[]; blocks: CalBlock[]; externals: CalExternal[];
  today: string; nowMin: number; slotInterval: number; services: Service[];
  customers: Pick<Customer, 'id' | 'first_name' | 'last_name' | 'phone_e164'>[];
}
type Dlg =
  | { t: 'new'; date: string; time: string } | { t: 'booking'; id: string }
  | { t: 'block-new'; date: string; time: string } | { t: 'block'; id: string } | { t: 'external'; id: string } | null;

const isoWeekday = (date: string) => { const d = new Date(`${date}T12:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; };
function shift(date: string, view: CalView, dir: -1 | 1): string {
  const d = new Date(`${date}T12:00:00Z`);
  if (view === 'month') { d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + dir); }
  else d.setUTCDate(d.getUTCDate() + (view === 'week' ? 7 : 1) * dir);
  return d.toISOString().slice(0, 10);
}
const dayLabel = (date: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-ES', { ...opts, timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));

/** Tramos del día fuera del horario comercial (se pintan más oscuros). */
function closedGaps(open: { start: number; end: number }[], from: number, to: number) {
  const gaps: { start: number; end: number }[] = [];
  let cursor = from;
  for (const o of [...open].sort((a, b) => a.start - b.start)) {
    if (o.end <= cursor) continue;
    if (o.start > cursor) gaps.push({ start: cursor, end: Math.min(o.start, to) });
    cursor = Math.max(cursor, o.end);
  }
  if (cursor < to) gaps.push({ start: cursor, end: to });
  return gaps.filter((g) => g.end > g.start);
}

export function CalendarClient(p: Props) {
  const router = useRouter();
  const [navPending, startNav] = useTransition();
  const [dlg, setDlg] = useState<Dlg>(null);
  const [showCancelled, setShowCancelled] = useState(false);
  const [nowMin, setNowMin] = useState(p.nowMin);

  const go = (view: CalView, date: string) => startNav(() => router.push(`/admin/calendario?view=${view}&date=${date}`));

  useEffect(() => {
    if (p.viewIsDefault && window.matchMedia('(max-width: 767px)').matches) router.replace(`/admin/calendario?view=day&date=${p.focus}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const tick = () => {
      const parts = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: p.tz }).formatToParts(new Date());
      setNowMin(Number(parts.find((x) => x.type === 'hour')?.value) * 60 + Number(parts.find((x) => x.type === 'minute')?.value));
    };
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, [p.tz]);

  const visible = useMemo(() => p.bookings.filter((b) => showCancelled || b.status !== 'cancelled'), [p.bookings, showCancelled]);
  const byDate = useMemo(() => {
    const m = new Map<string, CalBooking[]>();
    for (const b of visible) m.set(b.date, [...(m.get(b.date) ?? []), b]);
    return m;
  }, [visible]);

  const defaultTime = () => {
    if (p.focus !== p.today) return '10:00';
    return minutesToHHMM(Math.min(Math.ceil((nowMin + 1) / p.slotInterval) * p.slotInterval, 1425));
  };
  const openNew = (date = p.focus, time = defaultTime()) => setDlg({ t: 'new', date, time });
  const booking = dlg?.t === 'booking' ? p.bookings.find((b) => b.id === dlg.id) ?? null : null;
  const block = dlg?.t === 'block' ? p.blocks.find((b) => b.id === dlg.id) ?? null : null;
  const external = dlg?.t === 'external' ? p.externals.find((e) => e.id === dlg.id) ?? null : null;

  const total = ((p.gridEnd - p.gridStart) / 60) * HOUR_PX;
  const hourMarks = Array.from({ length: Math.ceil((p.gridEnd - p.gridStart) / 60) }, (_, i) => p.gridStart + i * 60);
  const y = (min: number) => ((min - p.gridStart) / 60) * HOUR_PX;

  const renderDay = (date: string) => {
    const gaps = closedGaps(p.openByWeekday[isoWeekday(date)] ?? [], p.gridStart, p.gridEnd);
    const segs = (list: { segments: Segment[] }[]) => list.flatMap((x) => x.segments.filter((s) => s.date === date).map((s) => ({ x, s })));
    return (
      <div key={date} className="relative border-l border-white/[0.07]" style={{ height: total }}>
        <button type="button" tabIndex={-1} aria-hidden className="absolute inset-0 cursor-cell"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const raw = p.gridStart + ((e.clientY - r.top) / HOUR_PX) * 60;
            openNew(date, minutesToHHMM(Math.min(Math.floor(raw / p.slotInterval) * p.slotInterval, 1425)));
          }} />
        {hourMarks.map((m) => <div key={m} className="pointer-events-none absolute inset-x-0 border-t border-white/[0.06]" style={{ top: y(m) }} />)}
        {gaps.map((g) => <div key={g.start} className="pointer-events-none absolute inset-x-0 bg-black/35" style={{ top: y(g.start), height: y(g.end) - y(g.start) }} />)}
        {segs(p.blocks).map(({ x, s }) => {
          const blk = x as CalBlock;
          return (
            <button key={`${blk.id}${s.startMin}`} onClick={() => setDlg({ t: 'block', id: blk.id })}
              className="absolute inset-x-0 overflow-hidden border-y border-white/10 px-1.5 py-1 text-left text-[11px] text-white/60 [background:repeating-linear-gradient(135deg,rgb(255_255_255/0.07)_0_5px,transparent_5px_10px)]"
              style={{ top: y(Math.max(s.startMin, p.gridStart)), height: Math.max(y(Math.min(s.endMin, p.gridEnd)) - y(Math.max(s.startMin, p.gridStart)), 16) }}>
              <Lock className="mr-1 inline size-3" />{blk.title || 'Bloqueado'}
            </button>
          );
        })}
        {segs(p.externals).map(({ x, s }) => {
          const ev = x as CalExternal;
          return (
            <button key={`${ev.id}${s.startMin}`} onClick={() => setDlg({ t: 'external', id: ev.id })}
              className="absolute inset-x-0 overflow-hidden border-l-2 border-info/60 bg-info/10 px-1.5 py-0.5 text-left text-[11px] text-info"
              style={{ top: y(Math.max(s.startMin, p.gridStart)), height: Math.max(y(Math.min(s.endMin, p.gridEnd)) - y(Math.max(s.startMin, p.gridStart)), 16) }}>
              {ev.summary || 'Ocupado (Google)'}
            </button>
          );
        })}
        {(byDate.get(date) ?? []).map((b) => {
          const h = Math.max(y(b.endMin) - y(b.startMin) - 2, 20);
          const cancelled = b.status === 'cancelled';
          return (
            <button key={b.id} onClick={() => setDlg({ t: 'booking', id: b.id })} title={`${b.customerName} · ${b.serviceName}`}
              className={cn('absolute z-10 touch-manipulation overflow-hidden rounded-[3px] border border-l-[3px] px-1.5 py-0.5 text-left text-xs leading-tight transition-[filter] hover:brightness-125',
                STATUS_STYLE[b.status], cancelled ? 'left-1/2 right-0.5 opacity-70' : 'inset-x-0.5')}
              style={{ top: y(b.startMin) + 1, height: h }}>
              <span className={cn('font-semibold tabular-nums', cancelled && 'line-through')}>{minutesToHHMM(b.startMin)}</span> {b.customerName}
              {h > 38 && <span className="block truncate opacity-75">{b.serviceName}</span>}
            </button>
          );
        })}
        {date === p.today && nowMin >= p.gridStart && nowMin <= p.gridEnd && (
          <div className="pointer-events-none absolute inset-x-0 z-20 h-px bg-gold" style={{ top: y(nowMin) }}><span className="absolute -left-1 -top-[3px] size-[7px] rounded-full bg-gold" /></div>
        )}
      </div>
    );
  };

  const cols = `3.25rem repeat(${p.days.length}, minmax(0, 1fr))`;
  return (
    <div className="p-4 sm:p-8">
      {navPending && <div className="fixed inset-x-0 top-0 z-50 h-0.5 animate-pulse bg-gold" />}
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <button aria-label="Anterior" className="btn btn-line btn-sm px-2" onClick={() => go(p.view, shift(p.focus, p.view, -1))}><ChevronLeft className="size-4" /></button>
          <button className="btn btn-line btn-sm" onClick={() => go(p.view, p.today)}>Hoy</button>
          <button aria-label="Siguiente" className="btn btn-line btn-sm px-2" onClick={() => go(p.view, shift(p.focus, p.view, 1))}><ChevronRight className="size-4" /></button>
        </div>
        <h1 className="font-display text-2xl capitalize sm:text-3xl">{p.title}</h1>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Vista" className="flex overflow-hidden rounded-[3px] border border-white/15">
            {VIEWS.map((v) => (
              <button key={v.id} role="tab" aria-selected={p.view === v.id} onClick={() => go(v.id, p.focus)}
                className={cn('px-3 py-1.5 text-xs font-medium', p.view === v.id ? 'bg-gold text-carbon' : 'text-white/70 hover:text-white')}>{v.label}</button>
            ))}
          </div>
          <button className="btn btn-line btn-sm" onClick={() => setDlg({ t: 'block-new', date: p.focus, time: '14:00' })}><Lock className="size-3.5" /> Bloquear</button>
          <button className="btn btn-gold btn-sm" onClick={() => openNew()}><Plus className="size-3.5" /> Nueva cita</button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-white/65">
        {(['confirmed', 'completed', 'no_show'] as const).map((s) => (
          <span key={s} className="flex items-center gap-1.5"><span className={cn('size-2.5 rounded-sm border', STATUS_STYLE[s])} />{STATUS_LABEL[s]}</span>
        ))}
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm border border-info/60 bg-info/20" />Google Calendar</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm border border-white/20 bg-white/10" />Bloqueo</span>
        <label className="ml-auto flex cursor-pointer items-center gap-2"><input type="checkbox" className="size-3.5 accent-[#c5a15a]" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> Ver canceladas</label>
      </div>

      {p.view !== 'month' ? (
        <div className="panel overflow-x-auto scroll-thin">
          <div style={{ minWidth: p.days.length > 1 ? 780 : undefined }}>
            <div className="sticky top-0 z-20 grid border-b border-white/10 bg-carbon-2" style={{ gridTemplateColumns: cols }}>
              <div />
              {p.days.map((d) => (
                <button key={d} onClick={() => go('day', d)} className={cn('border-l border-white/[0.07] py-2.5 text-center text-sm capitalize hover:text-gold', d === p.today ? 'text-gold' : 'text-white/75')}>
                  {dayLabel(d, p.view === 'day' ? { weekday: 'long', day: 'numeric' } : { weekday: 'short', day: 'numeric' })}
                </button>
              ))}
            </div>
            <div className="grid" style={{ gridTemplateColumns: cols }}>
              <div className="relative" style={{ height: total }}>
                {hourMarks.map((m, i) => (
                  <span key={m} className="absolute right-2 text-[11px] tabular-nums text-mute" style={{ top: y(m), transform: i === 0 ? undefined : 'translateY(-50%)' }}>{minutesToHHMM(m)}</span>
                ))}
              </div>
              {p.days.map(renderDay)}
            </div>
          </div>
        </div>
      ) : (
        <div className="panel overflow-x-auto scroll-thin">
          <div className="min-w-[720px]">
            <div className="grid grid-cols-7 border-b border-white/10 text-center text-xs text-mute">
              {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => <div key={d} className="py-2">{d}</div>)}
            </div>
            <div className="grid grid-cols-7">
              {p.days.map((d) => {
                const items = byDate.get(d) ?? [];
                const blocked = p.blocks.some((b) => b.segments.some((s) => s.date === d && s.endMin - s.startMin >= 600));
                const outside = d.slice(0, 7) !== p.focus.slice(0, 7);
                return (
                  <div key={d} className={cn('min-h-28 border-b border-l border-white/[0.07] p-1.5', outside && 'bg-black/25')}>
                    <button onClick={() => go('day', d)} className={cn('mb-1 grid size-6 place-items-center rounded-full text-xs tabular-nums hover:text-gold', d === p.today ? 'bg-gold font-semibold text-carbon hover:text-carbon' : outside ? 'text-white/30' : 'text-white/75')}>{Number(d.slice(8))}</button>
                    {blocked && <p className="mb-1 flex items-center gap-1 text-[10px] text-white/50"><Lock className="size-2.5" /> Bloqueado</p>}
                    <div className="space-y-0.5">
                      {items.slice(0, 3).map((b) => (
                        <button key={b.id} onClick={() => setDlg({ t: 'booking', id: b.id })} className={cn('block w-full truncate rounded-[2px] border-l-2 px-1 py-px text-left text-[11px]', STATUS_STYLE[b.status], b.status === 'cancelled' && 'line-through opacity-70')}>
                          <span className="tabular-nums">{minutesToHHMM(b.startMin)}</span> {b.firstName}
                        </button>
                      ))}
                      {items.length > 3 && <button onClick={() => go('day', d)} className="text-[11px] text-mute hover:text-gold">+{items.length - 3} más</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {p.view !== 'month' && <p className="mt-3 text-xs text-mute">Toca un hueco libre para crear una cita en esa hora. Las franjas oscuras están fuera de tu horario.</p>}

      {dlg?.t === 'new' && <NewBookingDialog key={`${dlg.date}${dlg.time}`} open onClose={() => setDlg(null)} initial={{ date: dlg.date, time: dlg.time }} services={p.services} customers={p.customers} slotInterval={p.slotInterval} />}
      {dlg?.t === 'block-new' && <BlockDialog key={dlg.date} open onClose={() => setDlg(null)} initialDate={dlg.date} initialTime={dlg.time} />}
      {dlg?.t === 'booking' && booking && <BookingDetailDialog key={booking.id} booking={booking} onClose={() => setDlg(null)} services={p.services} slotInterval={p.slotInterval} tz={p.tz} />}
      {dlg?.t === 'block' && block && <BlockDetailDialog block={block} onClose={() => setDlg(null)} tz={p.tz} />}
      {dlg?.t === 'external' && external && (
        <div role="dialog" className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-md rounded-md border border-info/40 bg-carbon-2 p-4 text-sm md:bottom-6">
          <p className="text-info">{external.summary || 'Evento ocupado'}</p>
          <p className="mt-1 text-white/65">Viene de Google Calendar y bloquea ese horario en la web. Edítalo o bórralo desde Google Calendar.</p>
          <button className="btn btn-line btn-sm mt-3" onClick={() => setDlg(null)}>Entendido</button>
        </div>
      )}
    </div>
  );
}
