'use client';

/** Si una pantalla del panel falla, se muestra el motivo en vez de dejar el esqueleto de carga para siempre. */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="max-w-xl p-6 sm:p-8">
      <h1 className="text-3xl">No se pudo cargar esta pantalla</h1>
      <p className="mt-3 text-white/70">Suele ser un problema de conexión con la base de datos o de permisos. Pulsa «Reintentar»; si se repite, copia el detalle de abajo.</p>
      <p className="mt-4 break-words rounded border border-white/10 p-3 font-mono text-xs text-mute">
        {error.message || 'Error desconocido'}{error.digest ? ` (código ${error.digest})` : ''}
      </p>
      <button className="btn btn-gold mt-6" onClick={reset}>Reintentar</button>
    </div>
  );
}
