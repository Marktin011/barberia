import type { Metadata } from 'next';
import { ServiceManager } from '@/components/admin/forms/service-manager';
import { PageHeader } from '@/components/admin/page-header';
import { requireAdmin } from '@/lib/auth';
import type { Service } from '@/types/db';

export const metadata: Metadata = { title: 'Servicios' };

export default async function ServicesPage() {
  const { sb } = await requireAdmin();
  const { data, error } = await sb.from('services').select('*').order('sort_order').order('name');
  if (error) throw new Error(error.message);
  return (
    <div className="p-5 sm:p-8">
      <PageHeader title="Servicios" subtitle="Lo que ven tus clientes al reservar: nombre, duración y precio." />
      <ServiceManager services={(data ?? []) as Service[]} />
    </div>
  );
}
