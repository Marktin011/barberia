export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-4xl sm:text-5xl">{title}</h1>
        {subtitle && <p className="mt-2 text-white/60">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export const STATUS_LABEL = { confirmed: 'Confirmada', completed: 'Completada', cancelled: 'Cancelada', no_show: 'No se presentó' } as const;
export const STATUS_STYLE = {
  confirmed: 'border-gold/50 bg-gold/12 text-gold-soft',
  completed: 'border-ok/50 bg-ok/12 text-ok',
  cancelled: 'border-bad/40 bg-bad/10 text-bad',
  no_show: 'border-warn/50 bg-warn/12 text-warn',
} as const;

export function StatusBadge({ status }: { status: keyof typeof STATUS_LABEL }) {
  return <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>;
}
