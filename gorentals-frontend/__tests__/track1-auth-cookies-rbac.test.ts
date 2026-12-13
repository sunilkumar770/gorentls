// __tests__/track1-auth-cookies-rbac.test.ts
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import { generateTestJWT } from './helpers/mockHarness';

const TEST_SECRET = 'track1-test-jwt-secret-key-min-32-chars!!';

async function signTestJwt(payload: Record<string, any>) {
  return generateTestJWT(
    {
      sub: payload.sub,
      email: payload.email,
      userType: payload.userType,
      role: payload.role,
    },
    TEST_SECRET
  );
}

// ── Shared Mock Control Handles ──────────────────────────────────────────────
const mockCookieSet = vi.fn();
const mockCookieDelete = vi.fn();
const mockCookieGet = vi.fn();
const mockCookieGetAll = vi.fn(() => []);
const mockHeadersGet = vi.fn((_name: string) => null as string | null);

const mockRouterPush = vi.fn();
const mockRouterReplace = vi.fn();
const mockRouterRefresh = vi.fn();

const mockVerifyTurnstileToken = vi.fn(async () => ({ success: true }));

// Supabase client + admin client controllable handlers
const mockBrowserGetSession = vi.fn();
const mockBrowserGetUser = vi.fn();
const mockBrowserUpdateUser = vi.fn();
const mockBrowserSignOut = vi.fn(async () => ({ error: null }));
const mockBrowserOnAuthStateChange = vi.fn(() => ({
  data: { subscription: { unsubscribe: vi.fn() } },
}));
const mockBrowserFrom = vi.fn();

const mockSsrExchangeCodeForSession = vi.fn();
const mockSsrGetUser = vi.fn();
const mockSsrGetSession = vi.fn();
const mockSsrRefreshSession = vi.fn();
const mockSsrSignInWithPassword = vi.fn();
const mockSsrSignOut = vi.fn(async () => ({ error: null }));

const mockAdminFrom = vi.fn();
const mockAdminUpdateUserById = vi.fn(async () => ({ data: {}, error: null }));

const mockDeleteTokenAction = vi.fn(async () => {});

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    set: mockCookieSet,
    delete: mockCookieDelete,
    get: mockCookieGet,
    getAll: mockCookieGetAll,
  })),
  headers: vi.fn(async () => ({
    get: (name: string) => mockHeadersGet(name),
  })),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    replace: mockRouterReplace,
    refresh: mockRouterRefresh,
  }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: any) =>
    React.createElement('a', { href, ...props }, children),
}));

vi.mock('@/components/ui/Logo', () => ({
  LogoMark: () => React.createElement('span', { 'data-testid': 'logo-mark' }),
}));

vi.mock('react-hot-toast', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('@/lib/turnstile', () => ({
  verifyTurnstileToken: (...args: any[]) => (mockVerifyTurnstileToken as any)(...args),
}));

vi.mock('@/utils/rateLimiter', () => ({
  checkRateLimit: vi.fn(async () => ({ isBlocked: false, limit: 30, remaining: 29, retryAfterSeconds: 0 })),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: (...args: any[]) => (mockBrowserGetSession as any)(...args),
      getUser: (...args: any[]) => (mockBrowserGetUser as any)(...args),
      updateUser: (...args: any[]) => (mockBrowserUpdateUser as any)(...args),
      signOut: (...args: any[]) => (mockBrowserSignOut as any)(...args),
      onAuthStateChange: (...args: any[]) => (mockBrowserOnAuthStateChange as any)(...args),
    },
    from: (...args: any[]) => (mockBrowserFrom as any)(...args),
  },
  getSupabaseAdminClient: vi.fn(() => ({
    from: (...args: any[]) => (mockAdminFrom as any)(...args),
    auth: {
      admin: {
        updateUserById: (...args: any[]) => (mockAdminUpdateUserById as any)(...args),
      },
    },
  })),
  getSupabaseServerClientCached: vi.fn(),
  getSupabaseServerClient: vi.fn(),
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: vi.fn(() => ({
    from: (...args: any[]) => (mockAdminFrom as any)(...args),
    auth: {
      admin: {
        updateUserById: (...args: any[]) => (mockAdminUpdateUserById as any)(...args),
      },
    },
  })),
}));

vi.mock('jose', async () => {
  const actual = await vi.importActual<typeof import('jose')>('jose');
  return {
    ...actual,
    SignJWT: class {
      private claims: any;
      constructor(claims: any) {
        this.claims = claims;
      }
      setProtectedHeader() { return this; }
      setIssuedAt() { return this; }
      setExpirationTime() { return this; }
      async sign() {
        return generateTestJWT(
          {
            sub: this.claims?.sub,
            email: this.claims?.email,
            userType: this.claims?.app_metadata?.user_type,
            role: this.claims?.app_metadata?.role,
          },
          TEST_SECRET
        );
      }
    },
  };
});

vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn(() => ({
    from: (...args: any[]) => (mockAdminFrom as any)(...args),
    auth: {
      exchangeCodeForSession: (...args: any[]) => (mockSsrExchangeCodeForSession as any)(...args),
      getUser: (...args: any[]) => (mockSsrGetUser as any)(...args),
      getSession: (...args: any[]) => (mockSsrGetSession as any)(...args),
      refreshSession: (...args: any[]) => (mockSsrRefreshSession as any)(...args),
      signInWithPassword: (...args: any[]) => (mockSsrSignInWithPassword as any)(...args),
      signOut: (...args: any[]) => (mockSsrSignOut as any)(...args),
    },
  })),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    from: (...args: any[]) => (mockAdminFrom as any)(...args),
    auth: {
      admin: {
        updateUserById: (...args: any[]) => (mockAdminUpdateUserById as any)(...args),
      },
    },
  })),
}));

vi.mock('@/app/actions/auth', async () => {
  const actual = await vi.importActual<typeof import('@/app/actions/auth')>('@/app/actions/auth');
  return {
    ...actual,
    deleteTokenAction: (...args: any[]) => (mockDeleteTokenAction as any)(...args),
  };
});

describe('Track 1: Enterprise Auth, Cookie Authority, Zero-Loop RBAC & API Security', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
    vi.stubEnv('SUPABASE_JWT_SECRET', TEST_SECRET);
    mockCookieGet.mockReturnValue(undefined);
    mockCookieGetAll.mockReturnValue([]);
    mockHeadersGet.mockReturnValue(null);
    mockVerifyTurnstileToken.mockResolvedValue({ success: true });
    mockBrowserSignOut.mockResolvedValue({ error: null });
    mockSsrSignOut.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  describe('1. Single Cookie Authority (src/lib/auth-cookies.ts)', () => {
    it('resolves gorentls.com domain only for gorentls.com / *.gorentls.com in production', async () => {
      const { resolveAuthCookieDomain } = await import('@/lib/auth-cookies');
      expect(resolveAuthCookieDomain('www.gorentls.com')).toBe('gorentls.com');
      expect(resolveAuthCookieDomain('gorentls.com')).toBe('gorentls.com');
      expect(resolveAuthCookieDomain('evilgorentls.com')).toBeUndefined();
      expect(resolveAuthCookieDomain('preview-123.vercel.app')).toBeUndefined();
      expect(resolveAuthCookieDomain('localhost:3000')).toBeUndefined();
    });

    it('returns httpOnly: true and maxAge: 86400 in getAuthCookieOptions', async () => {
      const { getAuthCookieOptions } = await import('@/lib/auth-cookies');
      expect(getAuthCookieOptions('www.gorentls.com')).toEqual({
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 86400,
        domain: 'gorentls.com',
      });
      expect(getAuthCookieOptions('app-preview.vercel.app')).toEqual({
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 86400,
        domain: undefined,
      });
    });

    it('clears both domain-scoped and host-only cookies for gorentals_token & token', async () => {
      const { clearAuthCookies } = await import('@/lib/auth-cookies');
      const jar = { set: vi.fn() };
      clearAuthCookies(jar, 'www.gorentls.com');

      expect(jar.set).toHaveBeenCalledWith(
        'gorentals_token',
        '',
        expect.objectContaining({ httpOnly: true, maxAge: 0, path: '/' })
      );
      expect(jar.set).toHaveBeenCalledWith(
        'gorentals_token',
        '',
        expect.objectContaining({ httpOnly: true, maxAge: 0, path: '/', domain: 'gorentls.com' })
      );
      expect(jar.set).toHaveBeenCalledWith(
        'token',
        '',
        expect.objectContaining({ httpOnly: true, maxAge: 0, path: '/' })
      );
      expect(jar.set).toHaveBeenCalledWith(
        'token',
        '',
        expect.objectContaining({ httpOnly: true, maxAge: 0, path: '/', domain: 'gorentls.com' })
      );
    });

    it('copyResponseCookies preserves httpOnly and maxAge attributes', async () => {
      const { copyResponseCookies } = await import('@/lib/auth-cookies');
      const source = NextResponse.next();
      source.cookies.set('gorentals_token', 'tok-123', {
        httpOnly: true,
        maxAge: 86400,
        path: '/',
        sameSite: 'lax',
        secure: true,
      });
      const target = NextResponse.next();
      copyResponseCookies(source, target);

      const copied = target.cookies.get('gorentals_token');
      expect(copied?.value).toBe('tok-123');
      expect(copied?.httpOnly).toBe(true);
      expect(copied?.maxAge).toBe(86400);
    });
  });

  describe('2. Edge Middleware Canonical Host Redirect & Zero-Loop RBAC', () => {
    it('issues 308 redirect from apex gorentls.com to www.gorentls.com for GET page routes', async () => {
      const { baseMiddleware } = await import('@/middleware');
      const req = new NextRequest('https://gorentls.com/dashboard?tab=overview', {
        method: 'GET',
        headers: { host: 'gorentls.com' },
      });
      const res = await baseMiddleware(req);
      expect(res.status).toBe(308);
      expect(res.headers.get('location')).toBe('https://www.gorentls.com/dashboard?tab=overview');
    });

    it('does NOT redirect POST /api/webhooks/razorpay, GET /api/health, localhost, or *.vercel.app', async () => {
      const { baseMiddleware } = await import('@/middleware');

      const webhookReq = new NextRequest('https://gorentls.com/api/webhooks/razorpay', {
        method: 'POST',
        headers: { host: 'gorentls.com' },
      });
      const webhookRes = await baseMiddleware(webhookReq);
      expect(webhookRes.status).not.toBe(308);

      const healthReq = new NextRequest('https://gorentls.com/api/health', {
        method: 'GET',
        headers: { host: 'gorentls.com' },
      });
      const healthRes = await baseMiddleware(healthReq);
      expect(healthRes.status).not.toBe(308);

      const localReq = new NextRequest('http://localhost:3000/search', {
        method: 'GET',
        headers: { host: 'localhost:3000' },
      });
      const localRes = await baseMiddleware(localReq);
      expect(localRes.status).not.toBe(308);

      const previewReq = new NextRequest('https://foo.vercel.app/search', {
        method: 'GET',
        headers: { host: 'foo.vercel.app' },
      });
      const previewRes = await baseMiddleware(previewReq);
      expect(previewRes.status).not.toBe(308);
    });

    it('permits /admin when JWT role is stale RENTER but Edge public.users check confirms active SUPER_ADMIN', async () => {
      const staleJwt = await signTestJwt({ sub: 'super-admin-1', role: 'RENTER', userType: 'RENTER' });
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify([{ user_type: 'SUPER_ADMIN', is_active: true }]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        )
      );

      const { baseMiddleware } = await import('@/middleware');
      const req = new NextRequest('https://www.gorentls.com/admin', {
        headers: { cookie: `gorentals_token=${staleJwt}` },
      });
      const res = await baseMiddleware(req);
      expect(res.status).toBe(200);
      expect(res.headers.get('location')).toBeNull();
      expect(res.headers.get('x-middleware-request-x-user-role')).toBe('SUPER_ADMIN');
    });

    it('still redirects /admin -> /dashboard when public.users confirms RENTER', async () => {
      const renterJwt = await signTestJwt({ sub: 'renter-1', role: 'RENTER', userType: 'RENTER' });
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify([{ user_type: 'RENTER', is_active: true }]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        )
      );

      const { baseMiddleware } = await import('@/middleware');
      const req = new NextRequest('https://www.gorentls.com/admin', {
        headers: { cookie: `gorentals_token=${renterJwt}` },
      });
      const res = await baseMiddleware(req);
      expect(res.status).toBe(307);
      expect(res.headers.get('location')).toContain('/dashboard');
    });
  });

  describe('3. /auth/callback Recovery Isolation & Admin App-Metadata Sync', () => {
    it('OWNER with next=/reset-password redirects to /reset-password and clears gorentals_token', async () => {
      mockSsrExchangeCodeForSession.mockResolvedValue({
        data: { session: { access_token: 'rec-tok' } },
        error: null,
      });

      const { GET } = await import('@/app/auth/callback/route');
      const req = new Request('https://www.gorentls.com/auth/callback?code=abc&next=%2Freset-password', {
        headers: { host: 'www.gorentls.com' },
      });
      const res = await GET(req);
      expect(res.status).toBe(307);
      expect(res.headers.get('location')).toBe('https://www.gorentls.com/reset-password');
      expect(mockCookieSet).not.toHaveBeenCalledWith(
        'gorentals_token',
        'rec-tok',
        expect.anything()
      );
      expect(mockCookieSet).toHaveBeenCalledWith(
        'gorentals_token',
        '',
        expect.objectContaining({ maxAge: 0 })
      );
    });

    it('ADMIN login syncs app_metadata, refreshes session, sets httpOnly cookie, and redirects to /admin', async () => {
      mockSsrExchangeCodeForSession.mockResolvedValue({
        data: { session: { access_token: 'old-tok' } },
        error: null,
      });
      mockSsrGetUser.mockResolvedValue({
        data: { user: { id: 'admin-uuid-1', app_metadata: { user_type: 'RENTER' } } },
      });
      mockAdminFrom.mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { user_type: 'SUPER_ADMIN', is_active: true }, error: null }),
          }),
        }),
      });
      mockSsrRefreshSession.mockResolvedValue({
        data: { session: { access_token: 'fresh-admin-tok' } },
      });

      const { GET } = await import('@/app/auth/callback/route');
      const req = new Request('https://www.gorentls.com/auth/callback?code=xyz&next=%2Fdashboard', {
        headers: { host: 'www.gorentls.com' },
      });
      const res = await GET(req);

      expect(mockAdminUpdateUserById).toHaveBeenCalledWith('admin-uuid-1', {
        app_metadata: { user_type: 'SUPER_ADMIN', role: 'SUPER_ADMIN' },
      });
      expect(mockSsrRefreshSession).toHaveBeenCalled();
      expect(mockCookieSet).toHaveBeenCalledWith(
        'gorentals_token',
        'fresh-admin-tok',
        expect.objectContaining({ httpOnly: true, maxAge: 86400, domain: 'gorentls.com' })
      );
      expect(res.headers.get('location')).toBe('https://www.gorentls.com/admin');
    });
  });

  describe('4. OWASP Password Recovery (reset-password/page.tsx)', () => {
    it('globally signs out, deletes httpOnly token, and targets portal-aware ?reset=success redirect', async () => {
      vi.stubEnv('NODE_ENV', 'test');
      vi.useFakeTimers();

      mockBrowserGetSession.mockResolvedValue({ data: { session: { access_token: 'rec-sess' } } });
      mockBrowserGetUser.mockResolvedValue({
        data: { user: { id: 'admin-1', app_metadata: { user_type: 'SUPER_ADMIN' } } },
      });
      mockBrowserFrom.mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { user_type: 'SUPER_ADMIN' }, error: null }),
          }),
        }),
      });
      mockBrowserUpdateUser.mockResolvedValue({ error: null });

      const { default: ResetPasswordPage } = await import('@/app/(auth)/reset-password/page');
      render(React.createElement(ResetPasswordPage));

      await act(async () => {
        await Promise.resolve();
      });

      const inputs = screen.getAllByPlaceholderText('••••••••');
      fireEvent.change(inputs[0], { target: { value: 'StrongPass1!' } });
      fireEvent.change(inputs[1], { target: { value: 'StrongPass1!' } });

      const submitBtn = screen.getByRole('button', { name: /Secure Reset Password/i });
      expect((submitBtn as HTMLButtonElement).disabled).toBe(false);

      await act(async () => {
        fireEvent.click(submitBtn);
        await Promise.resolve();
      });

      expect(mockBrowserUpdateUser).toHaveBeenCalledWith({ password: 'StrongPass1!' });
      expect(mockBrowserSignOut).toHaveBeenCalledWith({ scope: 'global' });
      expect(mockDeleteTokenAction).toHaveBeenCalled();

      const manualLink = screen.getByRole('link', { name: /Return to secure gateway immediately/i });
      expect(manualLink.getAttribute('href')).toBe('/admin/login?reset=success');

      for (let i = 0; i < 5; i++) {
        await act(async () => {
          vi.advanceTimersByTime(1000);
          await Promise.resolve();
        });
      }
      expect(mockRouterReplace).toHaveBeenCalledWith('/admin/login?reset=success');
    });
  });

  describe('5. signInAction Deactivated User Guard', () => {
    it('rejects is_active: false and calls supabase.auth.signOut()', async () => {
      mockHeadersGet.mockReturnValue('www.gorentls.com');
      mockSsrSignInWithPassword.mockResolvedValue({
        data: { user: { id: 'u-inactive' }, session: { access_token: 'tok' } },
        error: null,
      });
      mockAdminFrom.mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: 'u-inactive', email: 'u@gorentls.com', user_type: 'RENTER', is_active: false },
              error: null,
            }),
            single: async () => ({
              data: { id: 'u-inactive', email: 'u@gorentls.com', user_type: 'RENTER', is_active: false },
              error: null,
            }),
          }),
        }),
      });

      const { signInAction } = await import('@/app/actions/auth');
      const res = await signInAction('u@gorentls.com', 'Password@123', 'valid-cf-token');
      expect(mockSsrSignOut).toHaveBeenCalled();
      expect(res.error).toBe('Your account has been deactivated. Please contact support.');
    });
  });

  describe('6. Fail-Closed verifyHybridRequestAuth', () => {
    it('rejects DB error, dbUser === null, and is_active === false; ignores csrf_token= and malformed cookies', async () => {
      const jwt = await signTestJwt({ sub: 'user-hyb-1', role: 'OWNER', userType: 'OWNER' });
      const { verifyHybridRequestAuth } = await import('@/lib/auth/verifyHybridRequestAuth');

      // Case A: csrf_token= should NOT match token=; malformed % should not throw URIError
      const csrfReq = new Request('https://www.gorentls.com/api/owner/test', {
        headers: { cookie: `csrf_token=${jwt}; broken=%E0%A4%A` },
      });
      const csrfRes = await verifyHybridRequestAuth(csrfReq);
      expect(csrfRes.auth).toBeNull();
      expect(csrfRes.errorResponse?.status).toBe(401);

      // Case B: DB error fails closed (403/500/not null errorResponse)
      mockAdminFrom.mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: { message: 'DB outage' } }),
          }),
        }),
      });
      const dbErrReq = new Request('https://www.gorentls.com/api/owner/test', {
        headers: { Authorization: `Bearer ${jwt}` },
      });
      const dbErrRes = await verifyHybridRequestAuth(dbErrReq);
      expect(dbErrRes.auth).toBeNull();
      expect(dbErrRes.errorResponse).not.toBeNull();

      // Case C: dbUser === null fails closed
      mockAdminFrom.mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      });
      const missingUserRes = await verifyHybridRequestAuth(dbErrReq);
      expect(missingUserRes.auth).toBeNull();
      expect(missingUserRes.errorResponse?.status).toBe(403);

      // Case D: is_active === false fails closed with 403
      mockAdminFrom.mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { user_type: 'OWNER', full_name: 'O', is_active: false },
              error: null,
            }),
          }),
        }),
      });
      const inactiveRes = await verifyHybridRequestAuth(dbErrReq);
      expect(inactiveRes.auth).toBeNull();
      expect(inactiveRes.errorResponse?.status).toBe(403);
    });
  });

  describe('7. switch-role/route.ts Hardening', () => {
    it('rejects is_active: false with 403 and uses host-aware cookie domain on evilgorentls.com', async () => {
      const jwt = await signTestJwt({ sub: 'user-sr-1', role: 'RENTER', userType: 'RENTER', email: 'u@gorentls.com' });
      const { POST } = await import('@/app/api/auth/switch-role/route');

      // Deactivated user -> 403
      mockAdminFrom.mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { user_type: 'RENTER', email: 'u@gorentls.com', full_name: 'U', is_active: false },
              error: null,
            }),
          }),
        }),
      });

      const reqInactive = new NextRequest('https://evilgorentls.com/api/auth/switch-role', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwt}`,
          host: 'evilgorentls.com',
        },
        body: JSON.stringify({ role: 'owner' }),
      });
      const resInactive = await POST(reqInactive);
      expect(resInactive.status).toBe(403);

      // Active user on evilgorentls.com -> must NOT set domain: 'gorentls.com'
      mockAdminFrom.mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { user_type: 'RENTER', email: 'u@gorentls.com', full_name: 'U', is_active: true },
              error: null,
            }),
          }),
        }),
        update: () => ({
          eq: () => ({
            select: () => ({
              maybeSingle: async () => ({
                data: { id: 'user-sr-1', user_type: 'OWNER', email: 'u@gorentls.com', full_name: 'U' },
                error: null,
              }),
            }),
          }),
        }),
      });

      const reqEvil = new NextRequest('https://evilgorentls.com/api/auth/switch-role', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwt}`,
          host: 'evilgorentls.com',
        },
        body: JSON.stringify({ role: 'owner' }),
      });
      const resEvil = await POST(reqEvil);
      expect(resEvil.status).toBe(200);
      expect(mockCookieSet).toHaveBeenCalledWith(
        'gorentals_token',
        expect.any(String),
        expect.objectContaining({ httpOnly: true, maxAge: 86400, domain: undefined })
      );
      const bodyEvil = await resEvil.json();
      expect(bodyEvil.token).toBeTruthy();
      for (const call of mockCookieSet.mock.calls) {
        if (call[0] === 'gorentals_token' && call[2]) {
          expect(call[2].domain).toBeUndefined();
        }
      }
    });
  });
});
