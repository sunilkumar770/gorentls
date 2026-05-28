import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { parseToken, isTokenExpired } from './utils/jwt';

// Protected paths matching
const PROTECTED_PATHS = [
  '/dashboard',
  '/checkout',
  '/owner',
  '/create-listing',
  '/profile',
  '/wishlist',
  '/my-rentals',
  '/notifications',
];

const ADMIN_PATHS = ['/admin'];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === '/admin/login') {
    return NextResponse.next();
  }

  const isProtected = PROTECTED_PATHS.some(path => pathname.startsWith(path));
  const isAdminPath = ADMIN_PATHS.some(path => pathname.startsWith(path));

  if (!isProtected && !isAdminPath) {
    return NextResponse.next();
  }

  const token = request.cookies.get('gorentals_token')?.value || request.cookies.get('token')?.value;

  if (!token) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('from', pathname);
    return NextResponse.redirect(url);
  }

  let userId = '';
  let role = 'RENTER';
  const jwtSecret = process.env.SUPABASE_JWT_SECRET;

  if (jwtSecret) {
    try {
      const secret = new TextEncoder().encode(jwtSecret);
      const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
      userId = payload.sub || '';
      const rawRole = ((payload.user_metadata as any)?.user_type || (payload.app_metadata as any)?.user_type || payload.role || 'RENTER') as string;
      role = rawRole.replace(/^ROLE_/, '').toUpperCase();
    } catch (err) {
      console.error('[SECURITY ALARM] Middleware JWT crypt validation failed:', err);
      const loginRedirect = NextResponse.redirect(new URL('/login', request.url));
      loginRedirect.cookies.delete('gorentals_token');
      loginRedirect.cookies.delete('token');
      return loginRedirect;
    }
  } else {
    // Local dev fallback when JWT secret is not configured
    const payload = parseToken(token);
    if (!payload || isTokenExpired(payload)) {
      const loginRedirect = NextResponse.redirect(new URL('/login', request.url));
      loginRedirect.cookies.delete('gorentals_token');
      loginRedirect.cookies.delete('token');
      return loginRedirect;
    }
    userId = payload.sub;
    role = payload.role;
  }

  // RBAC Checks
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const isAdmin = role === 'ADMIN' || isSuperAdmin;

  if (isAdminPath && !isAdmin) {
    console.error(`[Middleware] Access denied for admin path ${pathname}: Role is ${role}`);
    const dashUrl = request.nextUrl.clone();
    dashUrl.pathname = '/dashboard';
    dashUrl.search = '';
    return NextResponse.redirect(dashUrl);
  }

  const isOwnerPath = pathname.startsWith('/owner') || pathname.startsWith('/create-listing');
  if (isOwnerPath && !['OWNER', 'ADMIN', 'SUPER_ADMIN'].includes(role)) {
    console.error(`[Middleware] Access denied for owner path ${pathname}: Role is ${role}`);
    const dashUrl = request.nextUrl.clone();
    dashUrl.pathname = '/dashboard';
    dashUrl.search = '';
    return NextResponse.redirect(dashUrl);
  }

  const response = NextResponse.next();
  // Inject identity headers for RSC/server action downstream queries
  response.headers.set('x-user-id', userId);
  response.headers.set('x-user-role', role);
  return response;
}

export const config = {
  matcher: [
    '/dashboard/:path*',
    '/checkout/:path*',
    '/owner/:path*',
    '/create-listing/:path*',
    '/profile/:path*',
    '/wishlist/:path*',
    '/my-rentals/:path*',
    '/notifications/:path*',
    '/admin/:path*',
  ],
};

export default proxy;
