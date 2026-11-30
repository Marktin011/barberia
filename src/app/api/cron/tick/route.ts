import { NextResponse, type NextRequest } from 'next/server';
import { safeEqual } from '@/lib/crypto';
import { env, isSupabaseConfigured } from '@/lib/env';
import { runTick } from '@/lib/jobs';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Tarea periódica: cola de WhatsApp (recordatorios 24 h antes, reintentos), reintentos de Google Calendar,
 * sondeo/reconciliación de cambios externos y renovación del canal push.
 * Protegida con CRON_SECRET (Vercel Cron lo envía automáticamente como "Authorization: Bearer …"; pg_net también puede).
 */
async function handle(request: NextRequest) {
  const secret = env.cronSecret;
  if (!secret) return NextResponse.json({ ok: false, message: 'CRON_SECRET no configurado' }, { status: 503 });
  const header = request.headers.get('authorization') ?? '';
  if (!safeEqual(header, `Bearer ${secret}`)) return NextResponse.json({ ok: false }, { status: 401 });
  if (!isSupabaseConfigured()) return NextResponse.json({ ok: false, message: 'Supabase no configurado' }, { status: 503 });
  return NextResponse.json({ ok: true, ...(await runTick()) });
}

export const GET = handle;
export const POST = handle;
