import { Search } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/admin/page-header';
import { PagerLink } from '@/components/admin/forms/small-actions';
import { requireAdmin } from '@/lib/auth';
import { CUSTOMERS_PAGE_SIZE, loadCustomers } from '@/lib/data/admin';
import { formatPhone } from '@/lib/phone';
import { formatShortDate } from '@/lib/time';

export const metadata: Metadata = { title: 'Clientes' };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const { sb } = await requireAdmin();
  const sp = await searchParams;
  const q = (sp.q ?? '').slice(0, 60);
  const page = Math.max(0, Number.parseInt(sp.page ?? '0', 10) || 0);
  const { customers, total, tz } = await loadCustomers(sb, q, page);
  const pages = Math.max(1, Math.ceil(total / CUSTOMERS_PAGE_SIZE));
  const href = (n: number) => `/admin/clientes?${new URLSearchParams({ ...(q ? { q } : {}), page: String(n) })}`;

  return (
    <div className="p-5 sm:p-8">
      <PageHeader title="Clientes" subtitle={`${total} cliente${total === 1 ? '' : 's'} registrado${total === 1 ? '' : 's'}.`} />
      <form className="mb-6 flex max-w-md gap-2" role="search">
        <label className="relative flex-1"><span className="sr-only">Buscar cliente</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-mute" />
          <input name="q" defaultValue={q} placeholder="Nombre o teléfono" className="field pl-9" />
        </label>
        <button className="btn btn-line">Buscar</button>
      </form>

      {customers.length === 0 ? <p className="text-white/60">{q ? 'Ningún cliente coincide con la búsqueda.' : 'Aún no hay clientes. Aparecerán aquí con su primera reserva.'}</p> : (
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-white/10 text-xs text-mute">
              <tr><th className="px-4 py-3 font-normal">Cliente</th><th className="px-4 py-3 font-normal">Teléfono</th><th className="px-4 py-3 text-right font-normal">Visitas</th>
                <th className="px-4 py-3 font-normal">Última cita</th><th className="px-4 py-3 font-normal">Próxima</th></tr>
            </thead>
            <tbody className="divide-y divide-white/[0.07]">
              {customers.map((c) => (
                <tr key={c.id} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-3"><Link href={`/admin/clientes/${c.id}`} className="hover:text-gold">{c.first_name} {c.last_name}</Link>
                    {c.is_blocked && <span className="ml-2 rounded-full border border-bad/40 px-2 py-0.5 text-[10px] text-bad">Bloqueado</span>}</td>
                  <td className="px-4 py-3 tabular-nums text-white/75">{formatPhone(c.phone_e164)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{c.stats?.visits ?? 0}</td>
                  <td className="px-4 py-3 text-white/75">{c.stats?.last_visit_at ? formatShortDate(c.stats.last_visit_at, tz) : '—'}</td>
                  <td className="px-4 py-3 text-white/75">{c.stats?.next_booking_at ? formatShortDate(c.stats.next_booking_at, tz) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="mt-5 flex items-center justify-between text-sm text-mute">
          <span>Página {page + 1} de {pages}</span>
          <div className="flex gap-2"><PagerLink href={href(page - 1)} disabled={page === 0}>Anterior</PagerLink><PagerLink href={href(page + 1)} disabled={page + 1 >= pages}>Siguiente</PagerLink></div>
        </div>
      )}
    </div>
  );
}
