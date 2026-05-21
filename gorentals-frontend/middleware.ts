import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

// Routes that require authentication
const protectedRoutes = ['/dashboard', '/owner', '/admin', '/protected', '/checkout', '/book'];
// Routes that should redirect if user is already logged in
const authRoutes = ['/login', '/signup', '/forgot-password'];

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  // Create Supabase client for middleware
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return request.cookies.get(name)?.value;
        },
        set(name: string, value: string, options: CookieOptions) {
          request.cookies.set({ name, value, ...options });
          response = NextResponse.next({
            request: { headers: request.headers },
          });
          response.cookies.set({ name, value, ...options });
        },
        remove(name: string, options: CookieOptions) {
          request.cookies.set({ name, value: '', ...options });
          response = NextResponse.next({
            request: { headers: request.headers },
          });
          response.cookies.set({ name, value: '', ...options });
        },
      },
    }
  );

  // Refresh session if expired - critical for middleware auth checks
  await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  
  // Check if accessing protected route
  const isProtectedRoute = protectedRoutes.some(route => pathname.startsWith(route));
  // Check if accessing auth route
  const isAuthRoute = authRoutes.some(route => pathname.startsWith(route));

  // Get current user from session
  const { data: { user } } = await supabase.auth.getUser();

  // 1. Protect protected routes
  if (isProtectedRoute && !user) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('from', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // 2. Redirect authenticated users away from auth pages
  if (isAuthRoute && user) {
    // Determine redirect based on role if possible, else default to dashboard
    // For now, default to dashboard to prevent loops
    return NextResponse.redirect(new URL('/dashboard', request.url));
  }

  // 3. Special Admin Protection (Double check even if middleware passes)
  if (pathname.startsWith('/admin') && user) {
    // Fetch user role to verify admin status
    // Note: This adds a DB call in middleware. If latency is concern, 
    // rely on layout protection for role checks and use middleware only for auth existence.
    // For high security, we keep it here but accept slight latency.
    const { data: profile } = await supabase
      .from('users')
      .select('user_type')
      .eq('id', user.id)
      .single();

    if (!profile || (profile.user_type !== 'ADMIN' && profile.user_type !== 'SUPER_ADMIN')) {
      return NextResponse.redirect(new URL('/dashboard', request.url));
    }
  }

  return response;
}

// Configure which routes the middleware runs on
export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder
     */
    '/((?!_next/static|_next/image|favicon.ico|public|api).*)',
  ],
};
