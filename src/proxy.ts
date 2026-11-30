import { NextResponse, type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/proxy';

/** Primera barrera del panel: sin sesión no se llega a /admin. La autorización real (admin_users + RLS) está en el servidor. */
export async function proxy(request: NextRequest) {
  const { response, user } = await updateSession(request);
  const { pathname } = request.nextUrl;

  const redirectTo = (path: string, next?: string) => {
    const url = request.nextUrl.clone();
    url.pathname = path;
    url.search = '';
    if (next) url.searchParams.set('next', next);
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  };

  if (pathname.startsWith('/admin') && !user) return redirectTo('/login', pathname);
  if (pathname === '/login' && user) return redirectTo('/admin');
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export const config = { matcher: ['/admin/:path*', '/login'] };
