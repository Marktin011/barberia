import type { Metadata } from 'next';
import Link from 'next/link';
import { loadSettings } from '@/lib/data/shop';
import { isSupabaseConfigured } from '@/lib/env';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Política de privacidad' };

/*
 * PLANTILLA ORIENTATIVA. Antes de publicar, el titular del negocio debe revisarla (idealmente con asesoría legal)
 * y completarla con sus datos fiscales reales. Alternativa: poner la URL de tu política en Configuración → Negocio.
 */
export default async function Privacy() {
  let name = 'la barbería', phone = '';
  if (isSupabaseConfigured()) {
    try { const s = await loadSettings(); name = s.name; phone = s.phone; } catch { /* usa valores por defecto */ }
  }
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <Link href="/" className="font-display text-xl text-gold">{name}</Link>
      <h1 className="mt-8 text-4xl">Política de privacidad</h1>
      <div className="mt-8 space-y-6 text-white/75 [&_h2]:mb-2 [&_h2]:text-2xl [&_h2]:text-white">
        <section><h2>Responsable</h2><p>{name}. Para cualquier consulta sobre tus datos{phone ? `, llama al ${phone}` : ', contacta con nosotros en el establecimiento'}.</p></section>
        <section><h2>Qué datos tratamos y para qué</h2><p>Tu nombre, apellidos y teléfono, el servicio y la hora de tu cita. Los usamos únicamente para gestionar tu reserva, avisarte (confirmación, recordatorio 24 horas antes y cancelaciones) y atender tus consultas.</p></section>
        <section><h2>Base legal</h2><p>La ejecución de la reserva que solicitas y tu consentimiento para recibir mensajes de WhatsApp, que puedes retirar en cualquier momento.</p></section>
        <section><h2>Con quién compartimos los datos</h2><p>Solo con los proveedores necesarios para prestar el servicio (alojamiento y base de datos, envío de mensajes de WhatsApp y calendario de la barbería), que actúan como encargados del tratamiento.</p></section>
        <section><h2>Cuánto tiempo los conservamos</h2><p>Mientras exista relación con el cliente y durante los plazos legales aplicables. Las citas canceladas se conservan como historial.</p></section>
        <section><h2>Tus derechos</h2><p>Puedes solicitar acceso, rectificación, supresión, oposición, limitación y portabilidad. Si consideras que no hemos tratado tus datos correctamente, puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).</p></section>
      </div>
    </main>
  );
}
