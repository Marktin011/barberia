'use client';
import { Archive, ArchiveRestore, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { saveServiceAction, toggleServiceAction } from '@/app/admin/actions';
import { useAction } from '@/components/admin/use-action';
import { Dialog } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { cn, formatDuration, formatMoney } from '@/lib/utils';
import type { Service } from '@/types/db';

interface Draft { id?: string; name: string; description: string; durationMinutes: string; price: string; sortOrder: string; isActive: boolean }
const blank: Draft = { name: '', description: '', durationMinutes: '30', price: '15', sortOrder: '0', isActive: true };

export function ServiceManager({ services }: { services: Service[] }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const { pending, error, fields, run } = useAction();
  const toggle = useAction();
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const edit = (s: Service) => setDraft({ id: s.id, name: s.name, description: s.description, durationMinutes: String(s.duration_minutes), price: String(s.price_cents / 100), sortOrder: String(s.sort_order), isActive: s.is_active });

  return (
    <>
      <div className="mb-6 flex justify-end"><button className="btn btn-gold" onClick={() => setDraft({ ...blank, sortOrder: String((services.at(-1)?.sort_order ?? 0) + 10) })}><Plus className="size-4" /> Nuevo servicio</button></div>
      <div className="panel divide-y divide-white/[0.07]">
        {services.length === 0 && <p className="p-6 text-white/60">Todavía no has creado ningún servicio.</p>}
        {services.map((s) => (
          <div key={s.id} className={cn('flex flex-wrap items-center gap-x-6 gap-y-2 p-4 sm:px-6', !s.is_active && 'opacity-55')}>
            <div className="min-w-0 flex-1">
              <p className="font-display text-xl">{s.name} {!s.is_active && <span className="ml-2 rounded-full border border-white/20 px-2 py-0.5 font-sans text-[10px] text-mute">Archivado</span>}</p>
              {s.description && <p className="truncate text-sm text-mute">{s.description}</p>}
            </div>
            <span className="text-sm tabular-nums text-white/70">{formatDuration(s.duration_minutes)}</span>
            <span className="w-16 text-right font-display text-xl tabular-nums text-gold">{formatMoney(s.price_cents)}</span>
            <div className="flex gap-2">
              <button className="btn btn-line btn-sm" onClick={() => edit(s)}><Pencil className="size-3.5" /> Editar</button>
              <button className="btn btn-line btn-sm" disabled={toggle.pending} onClick={() => toggle.run(() => toggleServiceAction(s.id, !s.is_active))}>
                {s.is_active ? <><Archive className="size-3.5" /> Archivar</> : <><ArchiveRestore className="size-3.5" /> Reactivar</>}</button>
            </div>
          </div>
        ))}
      </div>
      <p className="help mt-3">Los servicios archivados desaparecen de la web pero se conservan en el historial de citas. Los cambios de precio no afectan a citas ya reservadas.</p>

      <Dialog open={draft !== null} onClose={() => setDraft(null)} title={draft?.id ? 'Editar servicio' : 'Nuevo servicio'}>
        {draft && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => saveServiceAction({ ...draft, durationMinutes: Number(draft.durationMinutes), price: Number(draft.price.replace(',', '.')), sortOrder: Number(draft.sortOrder) }), () => setDraft(null)); }}>
            <label className="block"><span className="label">Nombre</span><input className="field" value={draft.name} onChange={(e) => set({ name: e.target.value })} required maxLength={80} /><p className="error-text">{fields.name}</p></label>
            <label className="block"><span className="label">Descripción (opcional)</span><input className="field" value={draft.description} onChange={(e) => set({ description: e.target.value })} maxLength={300} /></label>
            <div className="grid grid-cols-2 gap-4">
              <label className="block"><span className="label">Duración (minutos)</span><input className="field" type="number" min={5} max={480} step={5} value={draft.durationMinutes} onChange={(e) => set({ durationMinutes: e.target.value })} required /><p className="error-text">{fields.durationMinutes}</p></label>
              <label className="block"><span className="label">Precio (€)</span><input className="field" inputMode="decimal" value={draft.price} onChange={(e) => set({ price: e.target.value })} required /><p className="error-text">{fields.price}</p></label>
            </div>
            <label className="block"><span className="label">Orden en la web</span><input className="field" type="number" min={0} value={draft.sortOrder} onChange={(e) => set({ sortOrder: e.target.value })} /></label>
            <label className="flex items-center gap-3 text-sm text-white/75"><input type="checkbox" className="size-4 accent-[#c5a15a]" checked={draft.isActive} onChange={(e) => set({ isActive: e.target.checked })} /> Visible en la web</label>
            {error && <p role="alert" className="text-sm text-bad">{error}</p>}
            <div className="flex justify-end gap-3"><button type="button" className="btn btn-line" onClick={() => setDraft(null)}>Cancelar</button><button className="btn btn-gold" disabled={pending}>{pending && <Spinner />} Guardar</button></div>
          </form>
        )}
      </Dialog>
    </>
  );
}
