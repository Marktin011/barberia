'use client';
import { Check, Copy, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useOnline } from '@/components/pwa/pwa';
import { Spinner } from '@/components/ui/spinner';
import { useToast } from '@/components/ui/toast';
import { cn, formatDuration } from '@/lib/utils';
import { nextAutoStep } from '@/lib/booking-nav';
import { MonthPicker } from './month-picker';
import { Turnstile } from './turnstile';

export interface FlowService { id: string; name: string; description: string; duration_minutes: number }
interface Slot { iso: string; label: string }
type DayMap = Record<string, Slot[]>;
interface Confirmed { booking: { id: string; serviceName: string; startAt: string; durationMinutes: number }; cancelPath: string }

const pad = (n: number) => String(n).padStart(2, '0');
const monthKey = (y: number, m: number) => `${y}-${pad(m)}`;
const lastDayOf = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li id={`paso-${n}`} className="reveal scroll-mt-20 grid grid-cols-[2.25rem_1fr] gap-x-4 sm:grid-cols-[3.5rem_1fr]">
      <span aria-hidden className="font-display text-4xl leading-none text-gold sm:text-5xl">{n}</span>
      <div className="min-w-0">
        <h3 className="mb-5 text-2xl leading-none sm:text-3xl">{title}</h3>
        {children}
      </div>
    </li>
  );
}

export function BookingFlow({ services, timezone, today, maxAdvanceDays, shopName, privacyUrl, whatsappEnabled, emailEnabled, turnstileSiteKey, shopWhatsapp }: {
  services: FlowService[]; timezone: string; today: string; maxAdvanceDays: number; shopName: string;
  privacyUrl: string; whatsappEnabled: boolean; emailEnabled: boolean; turnstileSiteKey: string; shopWhatsapp: string;
}) {
  const online = useOnline();
  const toast = useToast();
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [cursor, setCursor] = useState(() => { const [y, m] = today.split('-').map(Number) as [number, number]; return { y, m }; });
  const [days, setDays] = useState<DayMap>({});
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null); // mes cuyos huecos ya están cargados
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [form, setForm] = useState({ firstName: '', lastName: '', phone: '', email: '', notes: '', consent: false, website: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [tsToken, setTsToken] = useState('');
  const [tsKey, setTsKey] = useState(0);
  const [done, setDone] = useState<Confirmed | null>(null);
  const cache = useRef(new Map<string, DayMap>());
  const autoAdvance = useRef(true);
  const formRef = useRef<HTMLFormElement>(null);

  const service = useMemo(() => services.find((s) => s.id === serviceId) ?? null, [services, serviceId]);
  const [ty, tm] = today.split('-').map(Number) as [number, number];
  const limit = useMemo(() => {
    const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + maxAdvanceDays);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 };
  }, [today, maxAdvanceDays]);
  const idx = (c: { y: number; m: number }) => c.y * 12 + c.m;

  const fmtDate = useCallback((d: string) =>
    new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: timezone }).format(new Date(`${d}T12:00:00Z`)), [timezone]);

  // Carga de huecos del mes visible (el servidor devuelve todo el mes de una vez).
  useEffect(() => {
    if (!serviceId) return;
    const mk = monthKey(cursor.y, cursor.m);
    const hit = cache.current.get(`${serviceId}:${mk}`);
    if (hit) { setDays(hit); setLoadedKey(`${serviceId}:${mk}`); setLoadError(null); return; }
    const ctrl = new AbortController();
    setLoading(true); setLoadError(null);
    fetch(`/api/availability?serviceId=${serviceId}&from=${mk}-01&to=${mk}-${pad(lastDayOf(cursor.y, cursor.m))}`, { signal: ctrl.signal, cache: 'no-store' })
      .then(async (r) => { const j = (await r.json()) as { days?: DayMap; message?: string }; if (!r.ok || !j.days) throw new Error(j.message); return j.days; })
      .then((d) => { cache.current.set(`${serviceId}:${mk}`, d); setDays(d); setLoadedKey(`${serviceId}:${mk}`); })
      .catch((e: Error) => { if (e.name !== 'AbortError') setLoadError(e.message || 'No hemos podido cargar los horarios. Comprueba tu conexión.'); })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    return () => ctrl.abort();
  }, [serviceId, cursor, reload]);

  // Tras elegir servicio: se selecciona el primer día libre (avanzando de mes si hace falta) para reservar en pocos toques.
  useEffect(() => {
    if (!serviceId || loadError || !autoAdvance.current) return;
    const step = nextAutoStep({
      loadedKey, currentKey: `${serviceId}:${monthKey(cursor.y, cursor.m)}`, availableCount: Object.keys(days).length,
      cursorIdx: idx(cursor), limitIdx: idx(limit),
    });
    if (step === 'select') { autoAdvance.current = false; setDate((d) => d ?? Object.keys(days).sort()[0]!); }
    else if (step === 'advance') setCursor((c) => (c.m === 12 ? { y: c.y + 1, m: 1 } : { y: c.y, m: c.m + 1 }));
    else if (step === 'stop') autoAdvance.current = false;
  }, [days, loadedKey, loadError, serviceId, cursor, limit]);

  function chooseService(id: string) {
    if (id === serviceId) return;
    setServiceId(id); setDate(null); setSlot(null); setDays({}); setLoadedKey(null); setCursor({ y: ty, m: tm }); autoAdvance.current = true;
    setSubmitError(null);
    // En el móvil el paso siguiente queda fuera de pantalla: se desplaza solo para que se vea que ha funcionado.
    setTimeout(() => document.getElementById('paso-2')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 180);
  }
  function moveMonth(delta: number) {
    autoAdvance.current = false; setDate(null); setSlot(null); setDays({});
    setCursor((c) => { const n = c.y * 12 + (c.m - 1) + delta; return { y: Math.floor(n / 12), m: (n % 12) + 1 }; });
  }
  function chooseSlot(s: Slot) {
    setSlot(s);
    setTimeout(() => document.getElementById('paso-3')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!serviceId || !slot || submitting) return;
    setSubmitting(true); setErrors({}); setSubmitError(null);
    try {
      const res = await fetch('/api/bookings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceId, startAt: slot.iso, ...form, turnstileToken: tsToken || undefined }),
      });
      const json = (await res.json().catch(() => null)) as (Confirmed & { ok?: boolean; message?: string; fields?: Record<string, string> }) | null;
      if (res.ok && json?.ok) { setDone(json); return; }
      if (res.status === 422 && json?.fields) setErrors(json.fields);
      if (res.status === 409) { cache.current.clear(); setSlot(null); setReload((n) => n + 1); }
      setSubmitError(json?.message ?? 'No se pudo completar la reserva. Inténtalo de nuevo.');
    } catch {
      setSubmitError('Sin conexión. Comprueba tu Internet e inténtalo de nuevo.');
    } finally {
      setSubmitting(false); setTsToken(''); setTsKey((k) => k + 1);
    }
  }

  function reset() {
    cache.current.clear(); autoAdvance.current = true;
    setDone(null); setServiceId(null); setDate(null); setSlot(null); setDays({}); setLoadedKey(null); setCursor({ y: ty, m: tm });
    setForm((f) => ({ ...f, notes: '', consent: false }));
  }

  /* ───── Confirmación ───── */
  if (done) {
    const link = typeof window === 'undefined' ? done.cancelPath : `${window.location.origin}${done.cancelPath}`;
    const start = done.booking.startAt;
    return (
      <div className="reveal panel p-6 sm:p-10" role="status">
        <span className="grid size-12 place-items-center rounded-full border border-gold text-gold"><Check className="size-6" /></span>
        <h3 className="mt-5 text-3xl sm:text-4xl">Tu cita está confirmada</h3>
        <p className="mt-4 font-display text-2xl text-gold">
          {new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: timezone }).format(new Date(start))}
          {', '}
          {new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: timezone }).format(new Date(start))}
        </p>
        <p className="mt-1 text-white/80">{done.booking.serviceName} · {formatDuration(done.booking.durationMinutes)}</p>
        <p className="mt-5 max-w-lg text-sm text-white/65">
          {emailEnabled ? 'Te hemos enviado la confirmación por correo y recibirás un recordatorio 24 horas antes. Si no lo ves, revisa la carpeta de spam y márcalo como «no es spam». ' : whatsappEnabled ? 'Te hemos enviado la confirmación por WhatsApp y recibirás un recordatorio 24 horas antes. ' : ''}
          Si no puedes venir, cancela desde este enlace para liberar el hueco. Guárdalo: es personal.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {shopWhatsapp && (
            <a className="btn btn-gold btn-sm" target="_blank" rel="noreferrer"
              href={`https://wa.me/${shopWhatsapp}?text=${encodeURIComponent(`Hola, soy ${form.firstName} ${form.lastName}. He reservado ${done.booking.serviceName} el ${new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: timezone }).format(new Date(start))} a las ${new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: timezone }).format(new Date(start))}.`)}`}>
              Avisar a la barbería por WhatsApp
            </a>
          )}
          <a href={done.cancelPath} className="btn btn-line btn-sm">Gestionar mi cita</a>
          <button type="button" className="btn btn-quiet btn-sm" onClick={async () => { await navigator.clipboard.writeText(link).catch(() => undefined); toast('Enlace copiado', 'success'); }}>
            <Copy className="size-3.5" /> Copiar enlace
          </button>
        </div>
        <button type="button" onClick={reset} className="mt-8 text-sm text-gold underline-offset-4 hover:underline">Reservar otra cita en {shopName}</button>
      </div>
    );
  }

  const available = new Set(Object.keys(days));
  const daySlots = date ? days[date] ?? [] : [];
  const morning = daySlots.filter((s) => Number(s.label.slice(0, 2)) < 14);
  const afternoon = daySlots.filter((s) => Number(s.label.slice(0, 2)) >= 14);
  const exhausted = Boolean(serviceId) && !loading && !loadError && !autoAdvance.current && available.size === 0 && idx(cursor) >= idx(limit) && !date;

  return (
    <div>
      {!online && (
        <p role="alert" className="mb-8 flex items-center gap-2 rounded border border-warn/40 px-4 py-3 text-sm text-warn">
          <WifiOff className="size-4 shrink-0" /> Sin conexión. Necesitas Internet para consultar horarios y reservar.
        </p>
      )}
      <ol className="space-y-14">
        <Step n={1} title="Elige el servicio">
          {services.length === 0 ? <p className="text-white/60">Aún no hay servicios disponibles.</p> : (
            <div role="radiogroup" aria-label="Servicios" className="border-t border-white/10">
              {services.map((s) => {
                const selected = s.id === serviceId;
                return (
                  <button key={s.id} type="button" role="radio" aria-checked={selected} onClick={() => chooseService(s.id)}
                    className={cn('flex w-full touch-manipulation items-center gap-3 border-b border-white/10 py-4 pr-2 text-left transition-colors active:bg-gold/15',
                      selected ? 'border-l-4 border-l-gold bg-gold/10 pl-4' : 'pl-1 hover:bg-white/[0.03]')}>
                    <span className="min-w-0 flex-1">
                      <span className="block font-display text-xl sm:text-2xl">{s.name}</span>
                      {s.description && <span className="mt-1 block max-w-xl text-sm text-mute">{s.description}</span>}
                    </span>
                    <span className="shrink-0 text-sm tabular-nums text-mute">{formatDuration(s.duration_minutes)}</span>
                    <span aria-hidden className={cn('grid size-6 shrink-0 place-items-center rounded-full border', selected ? 'border-gold bg-gold text-carbon' : 'border-white/25')}>
                      {selected && <Check className="size-4" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </Step>

        {service && (
          <Step n={2} title="Elige día y hora">
            {loadError && (
              <p role="alert" className="mb-4 text-sm text-bad">{loadError}{' '}
                <button type="button" onClick={() => { cache.current.clear(); setReload((n) => n + 1); }} className="underline">Reintentar</button>
              </p>
            )}
            {exhausted ? (
              <p className="max-w-md text-white/70">No hay horarios libres en los próximos días. Vuelve a probar más tarde o contacta con la barbería.</p>
            ) : (
              <div className="grid gap-8 lg:grid-cols-[22rem_1fr]">
                <MonthPicker year={cursor.y} month={cursor.m} available={available} selected={date} today={today} loading={loading}
                  canPrev={idx(cursor) > idx({ y: ty, m: tm })} canNext={idx(cursor) < idx(limit)}
                  onSelect={(d) => { setDate(d); setSlot(null); }} onPrev={() => moveMonth(-1)} onNext={() => moveMonth(1)} />
                <div aria-live="polite">
                  {loading && !date ? <div className="skeleton h-32 rounded" /> : date ? (
                    <div className="reveal" key={date}>
                      <p className="mb-4 font-display text-2xl capitalize">{fmtDate(date)}</p>
                      {[['Mañana', morning], ['Tarde', afternoon]].map(([label, list]) => (list as Slot[]).length > 0 && (
                        <div key={label as string} className="mb-5">
                          <p className="mb-2 text-sm text-mute">{label as string}</p>
                          <div className="flex flex-wrap gap-2">
                            {(list as Slot[]).map((s) => <button key={s.iso} type="button" className="slot" aria-pressed={slot?.iso === s.iso} onClick={() => chooseSlot(s)}>{s.label}</button>)}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : <p className="text-white/60">Selecciona un día para ver las horas libres.</p>}
                </div>
              </div>
            )}
          </Step>
        )}

        {service && slot && date && (
          <Step n={3} title="Tus datos">
            <form ref={formRef} onSubmit={submit} noValidate className="max-w-xl space-y-5">
              <p className="flex flex-wrap items-baseline gap-x-3 border-l-2 border-gold pl-4 text-white/85">
                <span className="font-display text-xl">{service.name}</span>
                <span className="text-sm capitalize text-mute">{fmtDate(date)}, {slot.label}</span>
              </p>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Nombre" error={errors.firstName}>
                  <input className="field" autoComplete="given-name" value={form.firstName} aria-invalid={Boolean(errors.firstName)}
                    onChange={(e) => setForm({ ...form, firstName: e.target.value })} required maxLength={60} />
                </Field>
                <Field label="Apellidos" error={errors.lastName}>
                  <input className="field" autoComplete="family-name" value={form.lastName} aria-invalid={Boolean(errors.lastName)}
                    onChange={(e) => setForm({ ...form, lastName: e.target.value })} required maxLength={80} />
                </Field>
              </div>
              <Field label="Teléfono móvil" error={errors.phone} help={whatsappEnabled ? 'Te escribiremos por WhatsApp a este número.' : undefined}>
                <input className="field" type="tel" inputMode="tel" autoComplete="tel" placeholder="612 345 678" value={form.phone} aria-invalid={Boolean(errors.phone)}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })} required maxLength={25} />
              </Field>
              <Field label="Correo electrónico" error={errors.email} help={emailEnabled ? 'Aquí recibirás la confirmación y el recordatorio. Si no llega, mira en la carpeta de spam.' : undefined}>
                <input className="field" type="email" inputMode="email" autoComplete="email" placeholder="nombre@correo.com" value={form.email} aria-invalid={Boolean(errors.email)}
                  onChange={(e) => setForm({ ...form, email: e.target.value })} required maxLength={254} />
              </Field>
              <Field label="Nota para el barbero (opcional)" error={errors.notes}>
                <input className="field" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} maxLength={300} />
              </Field>
              {/* Señuelo anti-bots: invisible para personas */}
              <input tabIndex={-1} autoComplete="off" aria-hidden name="website" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })}
                className="absolute -left-[9999px] h-0 w-0 opacity-0" />
              <div>
                <label className="flex items-start gap-3 text-sm text-white/75">
                  <input type="checkbox" checked={form.consent} onChange={(e) => setForm({ ...form, consent: e.target.checked })} className="mt-0.5 size-4 accent-[#c5a15a]" />
                  <span>He leído la <a className="text-gold underline-offset-2 hover:underline" href={privacyUrl} target={privacyUrl.startsWith('http') ? '_blank' : undefined} rel="noreferrer">política de privacidad</a>
                    {emailEnabled || whatsappEnabled ? ' y acepto recibir avisos sobre mi cita (confirmación, recordatorio y cancelaciones).' : ' y acepto el tratamiento de mis datos para gestionar la cita.'}</span>
                </label>
                {errors.consent && <p className="error-text">{errors.consent}</p>}
              </div>
              {turnstileSiteKey && <Turnstile siteKey={turnstileSiteKey} onToken={setTsToken} resetKey={tsKey} />}
              {submitError && <p role="alert" className="rounded border border-bad/40 px-4 py-3 text-sm text-bad">{submitError}</p>}
              <button type="submit" disabled={submitting || !online || (Boolean(turnstileSiteKey) && !tsToken)} className="btn btn-gold w-full py-3.5 text-base sm:w-auto sm:min-w-56">
                {submitting ? <><Spinner /> Reservando…</> : 'Confirmar reserva'}
              </button>
            </form>
          </Step>
        )}
      </ol>
    </div>
  );
}

function Field({ label, error, help, children }: { label: string; error?: string | undefined; help?: string | undefined; children: ReactNode }) {
  return (
    <div>
      <label className="block"><span className="label">{label}</span>{children}</label>
      {error ? <p className="error-text">{error}</p> : help ? <p className="help">{help}</p> : null}
    </div>
  );
}
