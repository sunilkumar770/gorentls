/** @vitest-environment jsdom */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const {
  mockPush,
  mockRefresh,
  mockLogin,
  mockAdminSignIn,
  mockBuildProfile,
  mockVerifyTurnstileToken,
  mockSignInWithPassword,
  mockSignOut,
  mockRefreshSession,
  mockAdminUpdateUserById,
  mockAdminFrom,
  mockCookieSet,
  mockHeadersGet,
} = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockRefresh: vi.fn(),
  mockLogin: vi.fn(),
  mockAdminSignIn: vi.fn(),
  mockBuildProfile: vi.fn((d: any) => ({
    id: d.userId,
    email: d.email,
    fullName: d.fullName,
    role: d.userType,
  })),
  mockVerifyTurnstileToken: vi.fn(),
  mockSignInWithPassword: vi.fn(),
  mockSignOut: vi.fn(),
  mockRefreshSession: vi.fn(),
  mockAdminUpdateUserById: vi.fn(),
  mockAdminFrom: vi.fn(),
  mockCookieSet: vi.fn(),
  mockHeadersGet: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: any) => React.createElement('a', { href, ...props }, children),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ login: mockLogin }),
}));

vi.mock('@/services/auth', () => ({
  adminSignIn: (...args: any[]) => mockAdminSignIn(...args),
  buildProfile: (d: any) => mockBuildProfile(d),
}));

vi.mock('@/components/ui/Logo', () => ({
  LogoMark: () => React.createElement('span', { 'data-testid': 'logo-mark' }),
}));

vi.mock('@/components/ui/Turnstile', () => ({
  Turnstile: ({ onVerify, theme }: { onVerify: (t: string) => void; theme?: string }) =>
    React.createElement(
      'button',
      {
        type: 'button',
        'data-testid': 'mock-turnstile',
        'data-theme': theme ?? 'unset',
        onClick: () => onVerify('valid-cf-token'),
      },
      'Verify Human'
    ),
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: vi.fn(),
    getAll: () => [],
    set: (...args: any[]) => mockCookieSet(...args),
  }),
  headers: async () => ({
    get: (name: string) => mockHeadersGet(name),
  }),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  clearAuthCache: vi.fn(),
}));

vi.mock('@/lib/turnstile', () => ({
  verifyTurnstileToken: (...args: any[]) => mockVerifyTurnstileToken(...args),
}));

vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({
    auth: {
      signInWithPassword: (...args: any[]) => mockSignInWithPassword(...args),
      signOut: (...args: any[]) => mockSignOut(...args),
      refreshSession: (...args: any[]) => mockRefreshSession(...args),
    },
  }),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (...args: any[]) => mockAdminFrom(...args),
    auth: {
      admin: {
        updateUserById: (...args: any[]) => mockAdminUpdateUserById(...args),
      },
    },
  }),
}));

import AdminLoginPage from '@/app/(auth)/admin/login/page';
import { adminSignInAction } from '@/app/actions/auth';

describe('/admin/login Turnstile & Auth Hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-role-key');
    mockVerifyTurnstileToken.mockResolvedValue({ success: true });
    mockSignOut.mockResolvedValue({ error: null });
    mockAdminUpdateUserById.mockResolvedValue({ data: {}, error: null });
    mockRefreshSession.mockResolvedValue({
      data: { session: { access_token: 'refreshed-tok', refresh_token: 'ref-tok' } },
      error: null,
    });
    mockHeadersGet.mockImplementation((h: string) => (h === 'host' ? 'www.gorentls.com' : null));
  });

  it('(1) AdminLoginPage renders dark Turnstile, gates submit until verified, and forwards token to adminSignIn', async () => {
    mockAdminSignIn.mockResolvedValueOnce({
      data: {
        accessToken: 'tok-1',
        refreshToken: 'ref-1',
        userType: 'ADMIN',
        email: 'admin@gorentls.com',
        fullName: 'Founder Admin',
        userId: 'admin-1',
      },
    });

    render(React.createElement(AdminLoginPage));

    const submitBtn = screen.getByRole('button', { name: /Access Control Panel/i }) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);

    const turnstileBtn = screen.getByTestId('mock-turnstile');
    expect(turnstileBtn.getAttribute('data-theme')).toBe('dark');

    fireEvent.change(screen.getByPlaceholderText('admin@gorentls.com'), {
      target: { value: 'admin@gorentls.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('••••••••'), {
      target: { value: 'secret123' },
    });

    fireEvent.click(turnstileBtn);
    expect(submitBtn.disabled).toBe(false);

    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockAdminSignIn).toHaveBeenCalledWith('admin@gorentls.com', 'secret123', 'valid-cf-token');
    });
    expect(mockPush).toHaveBeenCalledWith('/admin');
  });

  it('(2) Failed login clears Turnstile token so submit disables until re-verified', async () => {
    mockAdminSignIn.mockResolvedValueOnce({ error: 'Invalid credentials' });

    render(React.createElement(AdminLoginPage));

    const submitBtn = screen.getByRole('button', { name: /Access Control Panel/i }) as HTMLButtonElement;
    fireEvent.change(screen.getByPlaceholderText('admin@gorentls.com'), {
      target: { value: 'admin@gorentls.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('••••••••'), {
      target: { value: 'wrong' },
    });

    fireEvent.click(screen.getByTestId('mock-turnstile'));
    expect(submitBtn.disabled).toBe(false);

    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockAdminSignIn).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect((screen.getByRole('button', { name: /Access Control Panel/i }) as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it('(3) adminSignInAction rejects deactivated admin (is_active: false or null) and signs out', async () => {
    for (const activeVal of [false, null]) {
      vi.clearAllMocks();
      mockVerifyTurnstileToken.mockResolvedValueOnce({ success: true });
      mockSignInWithPassword.mockResolvedValueOnce({
        data: { user: { id: 'admin-1' }, session: { access_token: 'tok', refresh_token: 'ref' } },
        error: null,
      });
      mockAdminFrom.mockImplementation(() => ({
        select: () => ({
          eq: () => ({
            single: async () => ({
              data: { id: 'admin-1', email: 'admin@gorentls.com', user_type: 'ADMIN', is_active: activeVal },
              error: null,
            }),
          }),
        }),
      }));

      const res = await adminSignInAction('admin@gorentls.com', 'secret123', 'cf-token');
      expect(mockSignOut).toHaveBeenCalled();
      expect(res.error).toBe('Administrative account is deactivated. Contact a Super Admin.');
    }
  });

  it('(4) Host-aware cookie domain sets gorentls.com only on gorentls hosts under production', async () => {
    vi.stubEnv('NODE_ENV', 'production');

    const cases: Array<{ host: string; expectedDomain: string | undefined }> = [
      { host: 'www.gorentls.com', expectedDomain: 'gorentls.com' },
      { host: 'gorentls-git-preview.vercel.app', expectedDomain: undefined },
      { host: 'evilgorentls.com', expectedDomain: undefined },
    ];

    for (const { host, expectedDomain } of cases) {
      vi.clearAllMocks();
      mockVerifyTurnstileToken.mockResolvedValueOnce({ success: true });
      mockHeadersGet.mockImplementation((h: string) => (h === 'host' ? host : null));
      mockSignInWithPassword.mockResolvedValueOnce({
        data: { user: { id: 'admin-1' }, session: { access_token: 'tok', refresh_token: 'ref' } },
        error: null,
      });
      mockRefreshSession.mockResolvedValueOnce({
        data: { session: { access_token: 'refreshed-tok', refresh_token: 'ref-tok' } },
        error: null,
      });
      mockAdminFrom.mockImplementation(() => ({
        select: () => ({
          eq: () => ({
            single: async () => ({
              data: { id: 'admin-1', email: 'admin@gorentls.com', user_type: 'ADMIN', is_active: true, full_name: 'Admin' },
              error: null,
            }),
          }),
        }),
      }));

      const res = await adminSignInAction('admin@gorentls.com', 'secret123', 'cf-token');
      expect(res.success).toBe(true);
      expect(mockCookieSet).toHaveBeenCalledWith(
        'gorentals_token',
        'refreshed-tok',
        expect.objectContaining({
          domain: expectedDomain,
        })
      );
    }
  });
});
