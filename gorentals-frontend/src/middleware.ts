import { createServerClient } from '@supabase/ssr'
import { NextResponse, NextRequest } from 'next/server'
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt'
import { checkRateLimit } from '@/utils/rateLimiter'
import { RATE_LIMIT_EXCLUDED } from '@/lib/rateLimitConfig'
import {
  AUTH_TOKEN_COOKIE,
  LEGACY_TOKEN_COOKIE,
  getAuthCookieOptions,
  clearAuthCookies,
  copyResponseCookies,
} from '@/lib/auth-cookies'

async function fetchEdgeUserRole(userId: string): Promise<{ role: string; isActive: boolean } | null> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return null;
  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/users?id=eq.${encodeURIComponent(userId)}&select=user_type,is_active&limit=1`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          Accept: 'application/json',
        },
        cache: 'no-store',
      }
    );
    if (!res.ok) return null;
    const rows = (await res.json().catch(() => [])) as Array<{ user_type?: string | null; is_active?: boolean | null }>;
    const row = rows?.[0];
    if (!row) return null;
    const normalized = String(row.user_type || '').replace(/^ROLE_/, '').toUpperCase();
    return { role: normalized, isActive: row.is_active !== false && row.is_active !== null };
  } catch {
    return null;
  }
}

// Protected paths matching
const PROTECTED_PATHS = [
  '/dashboard',
  '/checkout',
  '/owner/', // Protected subroutes only (/owner/listings, etc.); exact /owner is public
  '/create-listing',
  '/profile',
  '/wishlist',
  '/my-rentals',
  '/rentals',
  '/renter',
  '/notifications',
];

const RENTER_PATHS = [
  '/my-rentals',
  '/rentals',
  '/renter',
  '/dashboard/renter',
];

const ADMIN_PATHS = ['/admin'];

const DECOMMISSIONED_CATEGORIES = new Set([
  'cameras',
  'camera',
  'electronics',
  'electronic',
  'event-equipment',
  'events',
  'drones',
  'drone',
  'laptops',
  'laptop',
  'projectors',
  'projector',
  'audio',
  'tents',
  'camping',
  'furniture',
  'tools',
  'gaming',
  'vr'
]);

export async function baseMiddleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Canonical host redirect: apex gorentls.com -> www.gorentls.com (GET/HEAD page routes only;
  // NEVER redirect POST webhooks, /api/*, /monitoring, /_next/*, or preview/local hosts).
  const rawHost =
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    request.nextUrl.hostname;
  const normalizedHost = rawHost.split(',')[0].split(':')[0].trim().toLowerCase();
  if (
    normalizedHost === 'gorentls.com' &&
    (request.method === 'GET' || request.method === 'HEAD') &&
    !pathname.startsWith('/api/') &&
    !pathname.startsWith('/monitoring') &&
    !pathname.startsWith('/_next/') &&
    !pathname.startsWith('/.well-known/')
  ) {
    const canonicalUrl = request.nextUrl.clone();
    canonicalUrl.protocol = 'https:';
    canonicalUrl.hostname = 'www.gorentls.com';
    canonicalUrl.port = '';
    return NextResponse.redirect(canonicalUrl, 308);
  }

  // 1. HTTP 410 Gone for decommissioned non-vehicle rental paths (/rent/cameras, etc.)
  if (pathname.startsWith('/rent/')) {
    const parts = pathname.split('/').filter(Boolean);
    if (parts.length >= 2) {
      const cat = parts[1].toLowerCase();
      if (DECOMMISSIONED_CATEGORIES.has(cat)) {
        return new NextResponse(
          `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>410 Gone — Category Retired | GoRentls</title><meta name="robots" content="noindex, follow"><style>body{font-family:sans-serif;max-width:600px;margin:60px auto;padding:20px;color:#1e293b;line-height:1.6}h1{color:#0f172a;font-size:28px}a{color:#4f46e5;font-weight:bold;text-decoration:none}</style></head><body><h1>410 Gone</h1><p>The <strong>${cat}</strong> category has been permanently retired. GoRentls is now a dedicated travel-vehicle charter marketplace for cars, tempo travellers, tourist buses, and bikes.</p><p><a href="/search">Browse Travel Vehicles &rarr;</a></p></body></html>`,
          {
            status: 410,
            statusText: 'Gone',
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
            },
          }
        );
      }
    }
  }

  // 2. Permanent 301 redirect for search queries targeting dead categories
  if (pathname === '/search') {
    const catParam = request.nextUrl.searchParams.get('category')?.toLowerCase();
    if (catParam && DECOMMISSIONED_CATEGORIES.has(catParam)) {
      const nextUrl = request.nextUrl.clone();
      nextUrl.searchParams.delete('category');
      return NextResponse.redirect(nextUrl, 301);
    }
  }

  // Global Financial Kill-Switch check
  if (request.method === 'POST' && pathname.startsWith('/api/payments')) {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (supabaseUrl && supabaseKey) {
      try {
        const configRes = await fetch(`${supabaseUrl}/rest/v1/system_config?key=eq.is_payments_frozen&select=value`, {
          headers: {
            'apikey': supabaseKey,
            'Authorization': `Bearer ${supabaseKey}`
          }
        });
        if (!configRes.ok) {
          console.error('[Proxy] Failed to check system payments freeze config: HTTP', configRes.status);
          return NextResponse.json(
            { error: 'Payment service temporarily unavailable. Please try again later.' },
            { status: 503 }
          );
        }
        const configData = await configRes.json().catch(() => []);
        if (configData && configData.length > 0 && configData[0].value === true) {
          console.warn('[Proxy] PAYMENT POST REJECTED: Payments are globally frozen.');
          return NextResponse.json(
            { error: 'Payments are currently frozen due to system maintenance. Please try again later.' },
            { status: 503 }
          );
        }
      } catch (err: any) {
        console.error('[Proxy] Failed to check system payments freeze config:', err.message);
        return NextResponse.json(
          { error: 'Payment service temporarily unavailable. Please try again later.' },
          { status: 503 }
        );
      }
    }
  }

  // Rate Limiting Check (Phase 4)
  const rateLimitRoutes = [
    '/login',
    '/signup',
    '/forgot-password',
    '/reset-password',
    '/api/auth',
    '/api/payments',
    '/api/disputes',
    '/api/jobs',
    '/api/owner/onboarding/verify-gstin',
    '/api/owner/onboarding/verify-bank',
    '/api/owner/payout-methods',
    '/contact',
    '/otp'
  ];
  const isExcluded = RATE_LIMIT_EXCLUDED.some(route => pathname.startsWith(route) || pathname === route);
  const isPrefetch =
    (request.method === 'GET' || request.method === 'HEAD') &&
    !pathname.startsWith('/api/') &&
    (request.headers.get('x-middleware-prefetch') === '1' ||
      request.headers.get('purpose') === 'prefetch');
  const isPageGet = request.method === 'GET' && !pathname.startsWith('/api/');

  const shouldRateLimit = !isExcluded && 
                          !isPrefetch && 
                          !isPageGet && 
                          rateLimitRoutes.some(route => pathname.startsWith(route) || pathname === route);

  if (shouldRateLimit) {
    const ip =
      (request as any).ip ||
      request.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim() ||
      request.headers.get('cf-connecting-ip')?.trim() ||
      request.headers.get('x-real-ip')?.trim() ||
      request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
      '127.0.0.1';
    
    // Attempt token extraction cryptographically for user-specific rate limiting
    let tempUserId: string | undefined = undefined;
    const authHeader = request.headers.get('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
  const token = bearerToken || request.cookies.get('gorentals_token')?.value || request.cookies.get('token')?.value;
    if (token) {
      try {
        const payload = await verifyAndParseToken(token);
        if (payload && !isTokenExpired(payload)) {
          tempUserId = payload.sub;
        }
      } catch {}
    }

    const rateResult = await checkRateLimit(ip, tempUserId, pathname);
    if (rateResult.isBlocked) {
      const headers = {
        'Retry-After': String(rateResult.retryAfterSeconds),
        'X-RateLimit-Limit': String(rateResult.limit),
        'X-RateLimit-Remaining': '0',
      };
      if (pathname.startsWith('/api/')) {
        return NextResponse.json(
          { error: 'Too many requests. Please try again later.' },
          { status: 429, headers }
        );
      } else {
        return new NextResponse(
          `<!DOCTYPE html>
<html>
<head>
  <title>Too Many Requests</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f1f5f9; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
    .card { background: #1e293b; padding: 2.5rem; border-radius: 1.5rem; border: 1px solid #334155; text-align: center; max-width: 400px; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.3); }
    h1 { margin-top: 0; color: #f59e0b; font-size: 1.5rem; }
    p { color: #94a3b8; font-size: 0.95rem; line-height: 1.5; }
    .timer { font-weight: bold; color: #38bdf8; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Too Many Requests</h1>
    <p>You have made too many requests recently. Please wait <span class="timer">${rateResult.retryAfterSeconds} seconds</span> and try again.</p>
  </div>
</body>
</html>`,
          { status: 429, headers: { ...headers, 'Content-Type': 'text/html' } }
        );
      }
    }
  }

  // Strip incoming user-identity headers to prevent header spoofing attacks
  request.headers.delete('x-user-id');
  request.headers.delete('x-user-role');
  request.headers.delete('x-user-email');
  request.headers.delete('x-user-phone');


  // Create an initial response
  let response = NextResponse.next({
    request: {
      headers: new Headers(request.headers),
    },
  });

  // Early exit for static files, public APIs, and auth callback to prevent unnecessary auth check overhead
  const isOwnerApi = pathname.startsWith('/api/owner');
  const isAdminApi = pathname.startsWith('/api/admin');
  const isPaymentsApi = pathname.startsWith('/api/payments');
  const isProtectedApi = isOwnerApi || isAdminApi || isPaymentsApi;
  const isPublicApi = pathname.startsWith('/api') && !isProtectedApi;

  // Early exit for static files, APIs, and auth callback to prevent unnecessary auth check overhead (Vector A)
  const isStaticAsset =
    pathname.startsWith('/_next') ||
    isPublicApi ||
    pathname.startsWith('/auth/callback') ||
    pathname.includes('favicon.ico') ||
    /\.(js|css|png|jpg|jpeg|gif|svg|ico|webp|avif|woff|woff2|ttf|otf|map|json|txt|xml|webmanifest)$/i.test(pathname);

  if (isStaticAsset) {
    return response;
  }

  // Allow admin login without session check
  if (pathname === '/admin/login') {
    return response;
  }

  // Exact '/owner' and '/owner/' are public (acquisition landing for prospects or dynamic command center for owners).
  // Any subpath under '/owner/' (e.g. /owner/listings, /owner/bookings, etc.) is strictly protected.
  const isOwnerSubpath = pathname.startsWith('/owner/') && pathname.replace(/\/+$/, '') !== '/owner';
  const isProtected = isOwnerSubpath || PROTECTED_PATHS.some(path => {
    if (path === '/owner/') return false;
    return pathname === path || pathname.startsWith(path + '/');
  });
  const isAdminPath = ADMIN_PATHS.some(path => pathname === path || pathname.startsWith(path + '/'));
  const isRenterRoute = RENTER_PATHS.some(path => pathname === path || pathname.startsWith(path + '/')) ||
    (pathname === '/dashboard' && request.nextUrl.searchParams.get('mode') === 'renter');

  // 1. Check for gorentals_token cookie and verify cryptographically (prevents Supabase desync loops)
  const authHeader = request.headers.get('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
  const token = bearerToken || request.cookies.get('gorentals_token')?.value || request.cookies.get('token')?.value;
  let userId: string | undefined = undefined;
  let role: string | undefined = undefined;

  if (token) {
    try {
      const payload = await verifyAndParseToken(token);
      if (payload && !isTokenExpired(payload)) {
        userId = payload.sub;
        role = payload.role;
      }
    } catch (tokenErr) {
      console.warn('[Proxy] Token validation failed:', tokenErr);
    }
  }

  const hasSupabaseAuthCookie = request.cookies.getAll().some(c => c.name.startsWith('sb-'));
  const isPublicGetFastPath =
    request.method === 'GET' &&
    !isProtected &&
    !isAdminPath &&
    !isProtectedApi &&
    !token &&
    !hasSupabaseAuthCookie;

  const hostHeader =
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    request.nextUrl.hostname;

  // 2. If token is invalid or missing, fall back to Supabase session validation
  // Skip Supabase auth round-trip on unauthenticated GET requests to public marketing/SEO pages
  if (!isPublicGetFastPath && (!userId || !role)) {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

    if (supabaseUrl && supabaseKey) {
      // Create Supabase SSR client to see if standard Supabase cookies exist
      const supabase = createServerClient(supabaseUrl, supabaseKey, {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) =>
              request.cookies.set(name, value)
            );
            const updatedHeaders = new Headers(request.headers);
            const serialized = request.cookies.toString();
            if (serialized) updatedHeaders.set('cookie', serialized);
            const nextRes = NextResponse.next({
              request: {
                headers: updatedHeaders,
              },
            });
            copyResponseCookies(response, nextRes);
            response = nextRes;
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options)
            );
          },
        },
      });

      try {
        const { data: { user: supabaseUser } } = await supabase.auth.getUser();
        const { data: { session } } = await supabase.auth.getSession();

        if (supabaseUser && session?.access_token) {
          // Write to BOTH request.cookies (for same-request RSC cookies()) and response.cookies
          request.cookies.set(AUTH_TOKEN_COOKIE, session.access_token);
          response.cookies.set(AUTH_TOKEN_COOKIE, session.access_token, getAuthCookieOptions(hostHeader));
          userId = supabaseUser.id;
          const rawRole = (supabaseUser?.app_metadata?.user_type || supabaseUser?.app_metadata?.role || (supabaseUser?.role && supabaseUser.role !== 'authenticated' && supabaseUser.role !== 'anon' ? supabaseUser.role : 'RENTER')) as string;
          role = rawRole.replace(/^ROLE_/, '').toUpperCase();
        }
      } catch (sbErr) {
        console.error('[Proxy] Supabase session check error:', sbErr);
      }
    }
  }

  // 3. Clear token cookie if session/token is confirmed invalid
  if (!userId || !role) {
    if (request.cookies.has(AUTH_TOKEN_COOKIE) || request.cookies.has(LEGACY_TOKEN_COOKIE)) {
      request.cookies.delete(AUTH_TOKEN_COOKIE);
      request.cookies.delete(LEGACY_TOKEN_COOKIE);
      clearAuthCookies(response.cookies, hostHeader);
    }
  }

  // 4a. Enforce API Protection for /api/owner/*, /api/admin/*, and /api/payments/*
  if (isProtectedApi) {
    if (!userId || !role) {
      return NextResponse.json(
        { error: 'Unauthorized: authentication required' },
        { status: 401 }
      );
    }
    if (isAdminApi && role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
      const dbCheck = await fetchEdgeUserRole(userId);
      if (dbCheck?.isActive && (dbCheck.role === 'ADMIN' || dbCheck.role === 'SUPER_ADMIN')) {
        role = dbCheck.role;
      } else {
        return NextResponse.json(
          { error: 'Forbidden: administrative privilege required' },
          { status: 403 }
        );
      }
    }
    if (isAdminApi && (role === 'ADMIN' || role === 'SUPER_ADMIN')) {
      const dbCheck = await fetchEdgeUserRole(userId);
      if (dbCheck && !dbCheck.isActive) {
        return NextResponse.json(
          { error: 'Forbidden: administrative account deactivated' },
          { status: 403 }
        );
      }
    }
    if (isOwnerApi && role !== 'OWNER' && role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
      const dbCheck = await fetchEdgeUserRole(userId);
      if (dbCheck?.isActive && ['OWNER', 'ADMIN', 'SUPER_ADMIN'].includes(dbCheck.role)) {
        role = dbCheck.role;
      } else {
        return NextResponse.json(
          { error: 'Forbidden: owner privilege required' },
          { status: 403 }
        );
      }
    }
    if (isOwnerApi && (role === 'OWNER' || role === 'ADMIN' || role === 'SUPER_ADMIN')) {
      const dbCheck = await fetchEdgeUserRole(userId);
      if (dbCheck && !dbCheck.isActive) {
        return NextResponse.json(
          { error: 'Forbidden: owner account deactivated' },
          { status: 403 }
        );
      }
    }
    const apiRequestHeaders = new Headers(request.headers);
    const serializedApiCookies = request.cookies.toString();
    if (serializedApiCookies) {
      apiRequestHeaders.set('cookie', serializedApiCookies);
    }
    apiRequestHeaders.set('x-user-id', userId);
    apiRequestHeaders.set('x-user-role', role);

    const apiResponse = NextResponse.next({
      request: {
        headers: apiRequestHeaders,
      },
    });
    copyResponseCookies(response, apiResponse);
    return apiResponse;
  }

  // 4. Enforce Access Guards and Inject Headers
  if (isProtected || isAdminPath) {
    if (!userId || !role) {
      // Redirect unauthenticated requests to login, encoding original path+query inside redirect only
      const loginPath = isAdminPath ? '/admin/login' : '/login';
      const loginUrl = new URL(loginPath, request.url);
      loginUrl.searchParams.set('redirect', `${pathname}${request.nextUrl.search}`);

      const redirectResponse = NextResponse.redirect(loginUrl);
      copyResponseCookies(response, redirectResponse);
      return redirectResponse;
    }

    // RBAC check for admin route
    let isSuperAdmin = role === 'SUPER_ADMIN';
    let isAdmin = role === 'ADMIN' || isSuperAdmin;

    if (isAdminPath && !isAdmin) {
      // Fallback: Check if Supabase session/user has admin claims before redirecting
      try {
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
        const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
        if (supabaseUrl && supabaseKey) {
          const supabase = createServerClient(supabaseUrl, supabaseKey, {
            cookies: {
              getAll() { return request.cookies.getAll(); },
              setAll() {},
            },
          });
          const { data: { user: sbUser } } = await supabase.auth.getUser();
          const sbRole = (sbUser?.app_metadata?.user_type || sbUser?.app_metadata?.role || '').replace(/^ROLE_/, '').toUpperCase();
          if (sbRole === 'ADMIN' || sbRole === 'SUPER_ADMIN') {
            role = sbRole;
            isAdmin = true;
            isSuperAdmin = sbRole === 'SUPER_ADMIN';
          }
        }
      } catch {}

      // Second fallback: Query authoritative public.users via Edge REST if JWT claims are still stale
      if (!isAdmin && userId) {
        const dbCheck = await fetchEdgeUserRole(userId);
        if (dbCheck?.isActive && (dbCheck.role === 'ADMIN' || dbCheck.role === 'SUPER_ADMIN')) {
          role = dbCheck.role;
          isAdmin = true;
          isSuperAdmin = dbCheck.role === 'SUPER_ADMIN';
        }
      }
    }

    if (isAdminPath && !isAdmin) {
      console.error(`[Proxy] Access denied for admin path ${pathname}: Role is ${role}`);
      const dashUrl = request.nextUrl.clone();
      dashUrl.pathname = '/dashboard';
      dashUrl.search = '';
      const redirectResponse = NextResponse.redirect(dashUrl);
      copyResponseCookies(response, redirectResponse);
      return redirectResponse;
    }

    // Option A: Strict Owner Isolation
    // Intercept ANY owner account (verified or pending) attempting to access renter-only routes or ?mode=renter
    if (isRenterRoute && userId) {
      const isOwnerAccount = role === 'OWNER' || role === 'ADMIN' || role === 'SUPER_ADMIN';

      if (isOwnerAccount) {
        const redirectUrl = request.nextUrl.clone();
        if (pathname === '/dashboard') {
          redirectUrl.pathname = '/dashboard';
          redirectUrl.search = '';
        } else {
          redirectUrl.pathname = '/dashboard/bookings';
          redirectUrl.search = '?blocked=renter_disabled';
        }

        const redirectResponse = NextResponse.redirect(redirectUrl);
        copyResponseCookies(response, redirectResponse);
        return redirectResponse;
      }
    }

    // Note: /owner and /create-listing RBAC is authoritatively handled by downstream Server Components
    // with full database profile access to prevent edge-vs-database ping-pong redirect loops.

    // Inject identity headers and synced cookies for downstream Server Components & Server Actions
    const requestHeaders = new Headers(request.headers);
    const serializedCookies = request.cookies.toString();
    if (serializedCookies) {
      requestHeaders.set('cookie', serializedCookies);
    }
    requestHeaders.set('x-user-id', userId);
    if (role) {
      requestHeaders.set('x-user-role', role);
    }

    const nextResponse = NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });
    copyResponseCookies(response, nextResponse);

    return nextResponse;
  }
 
  // Inject identity headers for authenticated users on public/hybrid routes (e.g. /owner)
  if (userId && role) {
    const requestHeaders = new Headers(request.headers);
    const serializedCookies = request.cookies.toString();
    if (serializedCookies) {
      requestHeaders.set('cookie', serializedCookies);
    }
    requestHeaders.set('x-user-id', userId);
    requestHeaders.set('x-user-role', role);

    const nextResponse = NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });
    copyResponseCookies(response, nextResponse);

    return nextResponse;
  }

  return response;
}

export async function middleware(request: NextRequest) {
  // Generate base64 nonce for CSP
  const nonce = btoa(crypto.randomUUID());
  
  // Set x-nonce header on the request so Next.js reads it and injects it into script tags
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);

  // Clone request with new headers
  const newRequest = new NextRequest(request, {
    headers: requestHeaders,
  });

  const response = await baseMiddleware(newRequest);

  const pathname = request.nextUrl.pathname;
  const isPage = !pathname.startsWith('/_next') &&
                 !pathname.startsWith('/api') &&
                 !/\.(js|css|png|jpg|jpeg|gif|svg|ico|webp|avif|woff|woff2|ttf|otf|map|json|txt|xml|webmanifest)$/i.test(pathname);

  if (isPage && response) {
    const isCheckout = pathname.startsWith('/checkout') || pathname.startsWith('/book');
    const trustedThirdPartyScripts =
      'https://checkout.razorpay.com https://challenges.cloudflare.com https://maps.googleapis.com https://www.googletagmanager.com https://www.clarity.ms https://connect.facebook.net https://cdnjs.cloudflare.com';
    const scriptCsp = isCheckout
      ? `script-src 'self' 'unsafe-eval' 'nonce-${nonce}' ${trustedThirdPartyScripts}`
      : `script-src 'self' 'nonce-${nonce}' ${trustedThirdPartyScripts}`;

    const cspHeader = [
      "default-src 'self'",
      scriptCsp,
      "worker-src 'self' blob:",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' blob: data: https://res.cloudinary.com https://*.supabase.co https://images.unsplash.com https://*.unsplash.com https://lh3.googleusercontent.com https://*.googleapis.com https://*.gstatic.com https://*.ggpht.com",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.razorpay.com https://checkout.razorpay.com https://api.gorentls.com https://*.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "frame-src 'self' https://challenges.cloudflare.com https://api.razorpay.com https://checkout.razorpay.com",
      "object-src 'none'",
      "base-uri 'self'",
      "report-uri /api/csp-report"
    ].join('; ');

    response.headers.set('Content-Security-Policy', cspHeader);
    response.headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};

export default middleware;
