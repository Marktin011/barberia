export default function Loading() {
  return (
    <div className="space-y-6 p-6 sm:p-8" aria-busy aria-label="Cargando">
      <div className="skeleton h-10 w-64 rounded" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-28 rounded-md" />)}</div>
      <div className="skeleton h-72 rounded-md" />
    </div>
  );
}
