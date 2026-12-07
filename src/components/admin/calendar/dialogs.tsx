'use client';
import { Ban, Check, MessageCircle, RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { cancelBookingAction, createBlockAction, createBookingAction, deleteBlockAction, retryCalendarSyncAction, updateBookingAction } from '@/app/admin/actions';
import { StatusBadge } from '@/components/admin/page-header';
import { useAction } from '@/components/admin/use-action';
import { Dialog } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import type { CalBlock, CalBooking } from '@/lib/data/admin';
import { formatDuration, formatMoney } from '@/lib/utils';
import type { Customer, Service } from '@/types/db';

type CustomerLite = Pick<Customer, 'id' | 'first_name' | 'last_name' | 'phone_e164'>;

const Err = ({ text }: { text?: string | undefined }) => (text ? <p className="error-text">{text}</p> : null);
const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="block"><span className="label">{label}</span>{children}</label>
);
const fmtLong = (iso: string, tz: string) =>
  new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(iso));
const fmtDay = (iso: string, tz: string) =>
  new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz }).format(new Date(iso));

/* ───────────── Nueva cita ───────────── */

export function NewBookingDialog({ open, onClose, initial, services, customers, slotInterval }: {
  open: boolean; onClose: () => void; initial: { date: string; time: string }; services: Service[]; customers: CustomerLite[]; slotInterval: number;
}) {
  const active = services.filter((s) => s.is_active);
  const [f, setF] = useState({ firstName: '', lastName: '', phone: '', email: '', serviceId: active[0]?.id ?? '', date: initial.date, time: initial.time, notes: '', notifyCustomer: true });
  const [search, setSearch] = useState('');
  const { pending, error, fields, run } = useAction();
  const set = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }));

  function pick(value: string) {
    setSearch(value);
    const c = customers.find((x) => `${x.first_name} ${x.last_name} · ${x.phone_e164}` === value);
    if (c) set({ firstName: c.first_name, lastName: c.last_name, phone: c.phone_e164 });
  }
  return (
    <Dialog open={open} onClose={onClose} title="Nueva cita" wide>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => createBookingAction(f), onClose); }}>
        <Row label="Buscar cliente existente">
          <input className="field" list="customers-list" value={search} onChange={(e) => pick(e.target.value)} placeholder="Escribe un nombre o teléfono…" />
          <datalist id="customers-list">{customers.map((c) => <option key={c.id} value={`${c.first_name} ${c.last_name} · ${c.phone_e164}`} />)}</datalist>
        </Row>
        <div className="grid gap-4 sm:grid-cols-2">
          <Row label="Nombre"><input className="field" value={f.firstName} onChange={(e) => set({ firstName: e.target.value })} required aria-invalid={Boolean(fields.firstName)} /><Err text={fields.firstName} /></Row>
          <Row label="Apellidos"><input className="field" value={f.lastName} onChange={(e) => set({ lastName: e.target.value })} aria-invalid={Boolean(fields.lastName)} /><Err text={fields.lastName} /></Row>
        </div>
        <Row label="Teléfono móvil"><input className="field" type="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} required aria-invalid={Boolean(fields.phone)} /><Err text={fields.phone} /></Row>
        <Row label="Correo electrónico (opcional, para el recordatorio)"><input className="field" type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} maxLength={254} /><Err text={fields.email} /></Row>
        <Row label="Servicio">
          <select className="field" value={f.serviceId} onChange={(e) => set({ serviceId: e.target.value })} required>
            {active.map((s) => <option key={s.id} value={s.id}>{s.name} · {formatDuration(s.duration_minutes)} · {formatMoney(s.price_cents)}</option>)}
          </select>
          <Err text={fields.serviceId} />
        </Row>
        <div className="grid gap-4 sm:grid-cols-2">
          <Row label="Día"><input className="field" type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} required /><Err text={fields.date} /></Row>
          <Row label="Hora"><input className="field" type="time" step={slotInterval * 60} value={f.time} onChange={(e) => set({ time: e.target.value })} required /><Err text={fields.time} /></Row>
        </div>
        <Row label="Notas"><input className="field" value={f.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={500} /></Row>
        <label className="flex items-center gap-3 text-sm text-white/75"><input type="checkbox" className="size-4 accent-[#c5a15a]" checked={f.notifyCustomer} onChange={(e) => set({ notifyCustomer: e.target.checked })} /> Avisar al cliente (WhatsApp o correo, según lo que tengas activado)</label>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <p className="help">Como barbero puedes citar fuera del horario habitual, pero nunca encima de otra cita.</p>
        <div className="flex justify-end gap-3"><button type="button" className="btn btn-line" onClick={onClose}>Cerrar</button>
          <button className="btn btn-gold" disabled={pending}>{pending && <Spinner />} Crear cita</button></div>
      </form>
    </Dialog>
  );
}

/* ───────────── Detalle / edición / cancelación ───────────── */

export function BookingDetailDialog({ booking, onClose, services, slotInterval, tz }: {
  booking: CalBooking | null; onClose: () => void; services: Service[]; slotInterval: number; tz: string;
}) {
  const [mode, setMode] = useState<'view' | 'edit' | 'cancel'>('view');
  const { pending, error, fields, run } = useAction();
  const [edit, setEdit] = useState<{ serviceId: string; date: string; time: string; notes: string; internalNotes: string; notify: boolean } | null>(null);
  const [cancel, setCancel] = useState({ reason: '', notify: true });
  const close = () => { setMode('view'); setEdit(null); onClose(); };
  const open = booking !== null;
  const b = booking;

  const status = (s: 'confirmed' | 'completed' | 'no_show') => b && run(() => updateBookingAction({ id: b.id, status: s }), close);
  const startEdit = () => b && (setEdit({ serviceId: b.serviceId ?? '', date: b.date, time: `${String(Math.floor(b.startMin / 60)).padStart(2, '0')}:${String(b.startMin % 60).padStart(2, '0')}`, notes: b.notes, internalNotes: b.internalNotes, notify: true }), setMode('edit'));

  return (
    <Dialog open={open} onClose={close} title={b ? b.customerName : 'Cita'} wide>
      {b && mode === 'view' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3"><StatusBadge status={b.status} />
            <span className="text-sm text-mute">{b.source === 'web' ? 'Reserva web' : 'Creada por el barbero'}</span></div>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <div><dt className="text-mute">Servicio</dt><dd>{b.serviceName} · {formatDuration(b.durationMinutes)} · {formatMoney(b.priceCents)}</dd></div>
            <div><dt className="text-mute">Cuándo</dt><dd className="capitalize">{fmtLong(b.startIso, tz)}</dd></div>
            <div><dt className="text-mute">Teléfono</dt><dd><a className="text-gold hover:underline" href={`tel:${b.phone}`}>{b.phone}</a></dd></div>
            <div><dt className="text-mute">Google Calendar</dt><dd>{b.syncStatus === 'synced' ? 'Sincronizada' : b.syncStatus === 'pending' ? 'Pendiente' : b.syncStatus === 'failed' ? 'Error de sincronización' : 'No aplica'}</dd></div>
            {b.notes && <div className="sm:col-span-2"><dt className="text-mute">Nota del cliente</dt><dd>{b.notes}</dd></div>}
            {b.internalNotes && <div className="sm:col-span-2"><dt className="text-mute">Nota interna</dt><dd>{b.internalNotes}</dd></div>}
            {b.syncError && b.syncStatus !== 'synced' && <div className="sm:col-span-2 text-warn"><dt className="sr-only">Error</dt><dd>{b.syncError}</dd></div>}
          </dl>
          {error && <p role="alert" className="text-sm text-bad">{error}</p>}
          <div className="flex flex-wrap gap-2 border-t border-white/10 pt-4">
            <a className="btn btn-line btn-sm" target="_blank" rel="noreferrer" href={`https://wa.me/${b.phone.replace('+', '')}`}><MessageCircle className="size-3.5" /> WhatsApp</a>
            {b.status !== 'cancelled' && <>
              <button className="btn btn-line btn-sm" onClick={startEdit}>Editar / mover</button>
              {b.status === 'confirmed' && <><button className="btn btn-line btn-sm" disabled={pending} onClick={() => status('completed')}><Check className="size-3.5" /> Completada</button>
                <button className="btn btn-line btn-sm" disabled={pending} onClick={() => status('no_show')}>No se presentó</button></>}
              {b.status !== 'confirmed' && <button className="btn btn-line btn-sm" disabled={pending} onClick={() => status('confirmed')}>Volver a confirmada</button>}
              {(b.syncStatus === 'failed' || b.syncStatus === 'pending') && <button className="btn btn-line btn-sm" disabled={pending} onClick={() => run(() => retryCalendarSyncAction(b.id))}><RefreshCw className="size-3.5" /> Sincronizar</button>}
              {b.status === 'confirmed' && <button className="btn btn-danger btn-sm ml-auto" onClick={() => setMode('cancel')}><Ban className="size-3.5" /> Cancelar cita</button>}
            </>}
          </div>
        </div>
      )}

      {b && mode === 'cancel' && (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => cancelBookingAction({ id: b.id, reason: cancel.reason, notifyCustomer: cancel.notify }), close); }}>
          <p className="text-white/80">Se liberará el horario y se actualizará Google Calendar. La cita se conserva en el historial como cancelada.</p>
          <Row label="Motivo (opcional)"><input className="field" value={cancel.reason} onChange={(e) => setCancel({ ...cancel, reason: e.target.value })} maxLength={300} /></Row>
          <label className="flex items-center gap-3 text-sm text-white/75"><input type="checkbox" className="size-4 accent-[#c5a15a]" checked={cancel.notify} onChange={(e) => setCancel({ ...cancel, notify: e.target.checked })} /> Avisar al cliente por WhatsApp</label>
          {error && <p role="alert" className="text-sm text-bad">{error}</p>}
          <div className="flex justify-end gap-3"><button type="button" className="btn btn-line" onClick={() => setMode('view')}>Volver</button>
            <button className="btn btn-danger" disabled={pending}>{pending && <Spinner />} Confirmar cancelación</button></div>
        </form>
      )}

      {b && mode === 'edit' && edit && (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => updateBookingAction({ id: b.id, serviceId: edit.serviceId || undefined, date: edit.date, time: edit.time, notes: edit.notes, internalNotes: edit.internalNotes, notifyCustomer: edit.notify }), close); }}>
          <Row label="Servicio">
            <select className="field" value={edit.serviceId} onChange={(e) => setEdit({ ...edit, serviceId: e.target.value })}>
              {services.filter((s) => s.is_active || s.id === b.serviceId).map((s) => <option key={s.id} value={s.id}>{s.name} · {formatDuration(s.duration_minutes)} · {formatMoney(s.price_cents)}</option>)}
            </select>
          </Row>
          <div className="grid gap-4 sm:grid-cols-2">
            <Row label="Día"><input className="field" type="date" value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} required /></Row>
            <Row label="Hora"><input className="field" type="time" step={slotInterval * 60} value={edit.time} onChange={(e) => setEdit({ ...edit, time: e.target.value })} required /></Row>
          </div>
          <Row label="Nota del cliente"><input className="field" value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} maxLength={500} /></Row>
          <Row label="Nota interna (solo la ves tú)"><input className="field" value={edit.internalNotes} onChange={(e) => setEdit({ ...edit, internalNotes: e.target.value })} maxLength={1000} /></Row>
          <label className="flex items-center gap-3 text-sm text-white/75"><input type="checkbox" className="size-4 accent-[#c5a15a]" checked={edit.notify} onChange={(e) => setEdit({ ...edit, notify: e.target.checked })} /> Si cambia la hora, avisar al cliente por WhatsApp</label>
          {(error || fields.date) && <p role="alert" className="text-sm text-bad">{error ?? fields.date}</p>}
          <div className="flex justify-end gap-3"><button type="button" className="btn btn-line" onClick={() => setMode('view')}>Volver</button>
            <button className="btn btn-gold" disabled={pending}>{pending && <Spinner />} Guardar cambios</button></div>
        </form>
      )}
    </Dialog>
  );
}

/* ───────────── Bloqueos ───────────── */

export function BlockDialog({ open, onClose, initialDate, initialTime }: { open: boolean; onClose: () => void; initialDate: string; initialTime: string }) {
  const [f, setF] = useState({ kind: 'break' as 'break' | 'vacation' | 'blocked', title: '', note: '', allDay: false, startDate: initialDate, endDate: initialDate, startTime: initialTime, endTime: initialTime });
  const { pending, error, run } = useAction();
  const set = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }));
  const kind = (k: typeof f.kind) => set({ kind: k, allDay: k === 'vacation' ? true : f.allDay });
  return (
    <Dialog open={open} onClose={onClose} title="Bloquear horario">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => createBlockAction({ ...f, startTime: f.allDay ? undefined : f.startTime, endTime: f.allDay ? undefined : f.endTime }), onClose); }}>
        <Row label="Tipo">
          <select className="field" value={f.kind} onChange={(e) => kind(e.target.value as typeof f.kind)}>
            <option value="break">Descanso</option><option value="vacation">Vacaciones</option><option value="blocked">No disponible</option>
          </select>
        </Row>
        <Row label="Título (opcional)"><input className="field" value={f.title} onChange={(e) => set({ title: e.target.value })} maxLength={120} placeholder="Ej.: Comida, médico…" /></Row>
        <label className="flex items-center gap-3 text-sm text-white/75"><input type="checkbox" className="size-4 accent-[#c5a15a]" checked={f.allDay} onChange={(e) => set({ allDay: e.target.checked })} /> Días completos</label>
        <div className="grid gap-4 sm:grid-cols-2">
          <Row label={f.allDay ? 'Desde el día' : 'Día de inicio'}><input className="field" type="date" value={f.startDate} onChange={(e) => set({ startDate: e.target.value, endDate: e.target.value > f.endDate ? e.target.value : f.endDate })} required /></Row>
          <Row label={f.allDay ? 'Hasta el día (incluido)' : 'Día de fin'}><input className="field" type="date" value={f.endDate} min={f.startDate} onChange={(e) => set({ endDate: e.target.value })} required /></Row>
          {!f.allDay && <>
            <Row label="Hora de inicio"><input className="field" type="time" value={f.startTime} onChange={(e) => set({ startTime: e.target.value })} required /></Row>
            <Row label="Hora de fin"><input className="field" type="time" value={f.endTime} onChange={(e) => set({ endTime: e.target.value })} required /></Row>
          </>}
        </div>
        <Row label="Nota"><input className="field" value={f.note} onChange={(e) => set({ note: e.target.value })} maxLength={500} /></Row>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <p className="help">Los clientes no podrán reservar en este periodo. Las citas que ya existan no se cancelan automáticamente.</p>
        <div className="flex justify-end gap-3"><button type="button" className="btn btn-line" onClick={onClose}>Cerrar</button>
          <button className="btn btn-gold" disabled={pending}>{pending && <Spinner />} Bloquear</button></div>
      </form>
    </Dialog>
  );
}

const KIND_LABEL = { break: 'Descanso', vacation: 'Vacaciones', blocked: 'No disponible' } as const;

export function BlockDetailDialog({ block, onClose, tz }: { block: CalBlock | null; onClose: () => void; tz: string }) {
  const { pending, error, run } = useAction();
  return (
    <Dialog open={block !== null} onClose={onClose} title={block?.title || (block ? KIND_LABEL[block.kind] : '')}>
      {block && (
        <div className="space-y-4">
          <p className="text-sm text-mute">{KIND_LABEL[block.kind]}</p>
          <p className="capitalize">{fmtDay(block.startIso, tz)} {new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(block.startIso))}
            {' → '}{fmtDay(block.endIso, tz)} {new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(block.endIso))}</p>
          {block.note && <p className="text-white/70">{block.note}</p>}
          {error && <p role="alert" className="text-sm text-bad">{error}</p>}
          <div className="flex justify-end"><button className="btn btn-danger" disabled={pending} onClick={() => run(() => deleteBlockAction(block.id), onClose)}>{pending ? <Spinner /> : <Trash2 className="size-4" />} Eliminar bloqueo</button></div>
        </div>
      )}
    </Dialog>
  );
}

