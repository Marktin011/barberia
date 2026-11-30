import { NextResponse } from 'next/server';
import { loadSettings } from '@/lib/data/shop';
import { isSupabaseConfigured } from '@/lib/env';

export const dynamic = 'force-dynamic';

/** Manifiesto del panel: la app instalada por el barbero abre directamente /admin. */
export async function GET() {
  let name = 'Barbería';
  if (isSupabaseConfigured()) {
    try { name = (await loadSettings()).name; } catch { /* nombre por defecto */ }
  }
  return NextResponse.json({
    id: '/admin', name: `${name} · Panel`, short_name: 'Panel', description: 'Gestión de citas de la barbería', lang: 'es',
    start_url: '/admin', scope: '/', display: 'standalone', orientation: 'any',
    background_color: '#111111', theme_color: '#111111',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Calendario', url: '/admin/calendario', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Clientes', url: '/admin/clientes', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
    ],
  }, { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=3600' } });
}
