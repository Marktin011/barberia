import { NextResponse, type NextRequest } from 'next/server';
import { getAdmin } from '@/lib/auth';
import { randomToken } from '@/lib/crypto';
import { env, isGoogleConfigured } from '@/lib/env';
import { buildAuthUrl, pkcePair } from '@/lib/google/oauth';

export const dynamic = 'force-dynamic';

/** Inicia OAuth 2.0 con Google (PKCE + state en cookie httpOnly). Solo el administrador puede iniciarlo. */
export async function GET(request: NextRequest) {
  if (!(await getAdmin())) return NextResponse.redirect(new URL('/login', request.url));
  if (!isGoogleConfigured()) return NextResponse.redirect(new URL('/admin/configuracion?google=error&reason=not_configured#google', request.url));

  const state = randomToken(24);
  const { verifier, challenge } = pkcePair();
  const response = NextResponse.redirect(buildAuthUrl(state, challenge));
  response.cookies.set('g_oauth', `${state}.${verifier}`, {
    httpOnly: true, secure: env.appUrl.startsWith('https://'), sameSite: 'lax', path: '/api/google', maxAge: 600,
  });
  return response;
}
