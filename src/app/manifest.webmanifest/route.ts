import { NextResponse } from 'next/server';
import { loadSettings } from '@/lib/data/shop';
import { isSupabaseConfigured } from '@/lib/env';

export const dynamic = 'force-dynamic';

export async function GET() {
  let name = 'Barbería';
  if (isSupabaseConfigured()) {
    try { name = (await loadSettings()).name; } catch { /* nombre por defecto */ }
  }
  return NextResponse.json({
    id: '/', name, short_name: name.slice(0, 12), description: 'Reserva tu cita online', lang: 'es',
    start_url: '/', scope: '/', display: 'standalone', orientation: 'portrait',
    background_color: '#111111', theme_color: '#111111',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }, { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=3600' } });
}
