import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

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
  // Strip incoming user-identity headers to prevent header spoofing attacks
  request.headers.delete('x-user-id');
  request.headers.delete('x-user-role');

  const { pathname } = request.nextUrl;

  // Create an initial response
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  // Early exit for static files, APIs, and auth callback to prevent unnecessary auth check overhead (Vector A)
  const isStaticAsset =
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api') ||
    pathname.startsWith('/auth/callback') ||
    pathname.includes('favicon.ico') ||
    /\.(js|css|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|otf|map|json)$/i.test(pathname);

  if (isStaticAsset) {
    return response;
  }

  // Allow admin login without session check
  if (pathname === '/admin/login') {
    return response;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

  if (!supabaseUrl || !supabaseKey) {
    return response;
  }

  // Create Supabase SSR client
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  // Get user. This automatically refreshes the session if expired.
  const { data: { user } } = await supabase.auth.getUser();

  // Retrieve current session to sync the access token
  const { data: { session } } = await supabase.auth.getSession();

  // Synchronize access token to gorentals_token cookie for legacy server components/actions compatibility
  if (session?.access_token) {
    request.cookies.set('gorentals_token', session.access_token);
    response = NextResponse.next({
      request: {
        headers: request.headers,
      },
    });
    response.cookies.set('gorentals_token', session.access_token, {
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      domain: request.nextUrl.hostname.endsWith('gorentls.com') ? 'gorentls.com' : undefined,
    });
  } else {
    // If session is missing but token cookie exists, clear it
    if (request.cookies.has('gorentals_token')) {
      request.cookies.delete('gorentals_token');
      response.cookies.delete('gorentals_token');
    }
  }

  const isProtected = PROTECTED_PATHS.some(path => pathname.startsWith(path));
  const isAdminPath = ADMIN_PATHS.some(path => pathname.startsWith(path));

  if (isProtected || isAdminPath) {
    if (!user) {
      // Redirect unauthenticated requests to login
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      url.searchParams.set('clear', 'true');
      url.searchParams.set('redirect', pathname);

      const redirectResponse = NextResponse.redirect(url);
      
      // Copy all cookies from the updated response to the redirect response
      response.cookies.getAll().forEach(cookie => {
        redirectResponse.cookies.set(cookie.name, cookie.value, {
          path: cookie.path,
          domain: cookie.domain,
          secure: cookie.secure,
          sameSite: cookie.sameSite,
          expires: cookie.expires,
        });
      });
      return redirectResponse;
    }

    // Role extraction and sanitization
    const rawRole = (user?.user_metadata?.user_type || user?.app_metadata?.user_type || user?.role || 'RENTER') as string;
    const role = rawRole.replace(/^ROLE_/, '').toUpperCase();
    const userId = user.id;

    // RBAC check for admin route
    const isSuperAdmin = role === 'SUPER_ADMIN';
    const isAdmin = role === 'ADMIN' || isSuperAdmin;

    if (isAdminPath && !isAdmin) {
      console.error(`[Proxy] Access denied for admin path ${pathname}: Role is ${role}`);
      const dashUrl = request.nextUrl.clone();
      dashUrl.pathname = '/dashboard';
      dashUrl.search = '';
      return NextResponse.redirect(dashUrl);
    }

    // RBAC check for owner route
    const isOwnerPath = pathname.startsWith('/owner');
    if (isOwnerPath && !['OWNER', 'ADMIN', 'SUPER_ADMIN'].includes(role)) {
      console.error(`[Proxy] Access denied for owner path ${pathname}: Role is ${role}`);
      const dashUrl = request.nextUrl.clone();
      dashUrl.pathname = '/dashboard';
      dashUrl.search = '';
      return NextResponse.redirect(dashUrl);
    }

    // Inject identity headers for downstream Server Components & Server Actions
    response.headers.set('x-user-id', userId);
    response.headers.set('x-user-role', role);
  }

  return response;
}

export const config = {
  matcher: [
    '/dashboard',
    '/dashboard/:path*',
    '/checkout',
    '/checkout/:path*',
    '/owner',
    '/owner/:path*',
    '/create-listing',
    '/create-listing/:path*',
    '/profile',
    '/profile/:path*',
    '/wishlist',
    '/wishlist/:path*',
    '/my-rentals',
    '/my-rentals/:path*',
    '/notifications',
    '/notifications/:path*',
    '/admin',
    '/admin/:path*',
  ],
};
