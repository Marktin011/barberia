import { NextResponse, type NextRequest } from 'next/server';
import { getAdmin } from '@/lib/auth';
import { encrypt, safeEqual } from '@/lib/crypto';
import { CALENDAR_SCOPE, emailFromIdToken, exchangeCode } from '@/lib/google/oauth';
import { initialSync } from '@/lib/google/sync';
import { runAfterResponse } from '@/lib/jobs';
import { adminDb } from '@/lib/supabase/admin';
import { errorMessage, safeLog } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const back = (reason: string, connected = false) => {
    const target = new URL(`/admin/configuracion?google=${connected ? 'connected' : 'error'}${reason ? `&reason=${reason}` : ''}#google`, request.url);
    const response = NextResponse.redirect(target);
    response.cookies.set('g_oauth', '', { path: '/api/google', maxAge: 0 });
    return response;
  };
  if (!(await getAdmin())) return NextResponse.redirect(new URL('/login', request.url));

  const params = request.nextUrl.searchParams;
  if (params.get('error')) return back(params.get('error') === 'access_denied' ? 'denied' : 'google_error');

  const [state, verifier] = (request.cookies.get('g_oauth')?.value ?? '').split('.');
  if (!state || !verifier || !safeEqual(state, params.get('state') ?? '')) return back('state');
  const code = params.get('code');
  if (!code) return back('code');

  try {
    const tokens = await exchangeCode(code, verifier);
    if (!tokens.refresh_token) return back('no_refresh');
    // Con permisos granulares el usuario puede desmarcar Calendar: sin ese permiso la conexión no sirve.
    if (!(tokens.scope ?? '').split(' ').includes(CALENDAR_SCOPE)) return back('scope');

    const { error } = await adminDb().from('calendar_connections').upsert({
      id: 1, account_email: emailFromIdToken(tokens.id_token), calendar_id: 'primary',
      refresh_token_ciphertext: encrypt(tokens.refresh_token, 'google:refresh'),
      access_token_ciphertext: encrypt(tokens.access_token, 'google:access'),
      access_token_expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
      scope: tokens.scope ?? '', status: 'active', sync_token: null, sync_lock_until: null, resync_requested: false,
      last_error: null, consecutive_failures: 0, watch_channel_id: null, watch_resource_id: null, watch_token_hash: null,
      watch_expires_at: null, watch_error: null,
    }, { onConflict: 'id' });
    if (error) throw new Error(error.message);

    runAfterResponse('google_initial_sync', initialSync);
    return back('', true);
  } catch (e) {
    safeLog('google_callback', { error: errorMessage(e).slice(0, 200) });
    return back('exchange');
  }
}
