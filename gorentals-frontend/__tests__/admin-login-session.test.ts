/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { adminSignIn } from '@/services/auth';
import { supabase } from '@/lib/supabase';

vi.mock('@/app/actions/auth', () => ({
  adminSignInAction: vi.fn(),
  setTokenAction: vi.fn().mockResolvedValue(undefined),
  deleteTokenAction: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      setSession: vi.fn().mockResolvedValue({ data: {}, error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
    from: vi.fn(),
  },
}));

describe('Admin Login & Session Sync Unit Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('adminSignIn calls supabase.auth.setSession when token and refreshToken are present', async () => {
    const { adminSignInAction } = await import('@/app/actions/auth');
    (adminSignInAction as any).mockResolvedValue({
      success: true,
      data: {
        accessToken: 'mock-access-token',
        refreshToken: 'mock-refresh-token',
        userType: 'ADMIN',
        email: 'admin@gorentls.com',
        fullName: 'Admin User',
        userId: 'admin-id-123',
      },
    });

    const result = await adminSignIn('admin@gorentls.com', 'password123');

    expect(result.error).toBeUndefined();
    expect(result.data).toBeDefined();
    expect(result.data?.accessToken).toBe('mock-access-token');
    expect(result.data?.refreshToken).toBe('mock-refresh-token');

    // Verify browser Supabase client session sync
    expect(supabase.auth.setSession).toHaveBeenCalledWith({
      access_token: 'mock-access-token',
      refresh_token: 'mock-refresh-token',
    });
  });

  it('adminSignIn handles failure cleanly when adminSignInAction returns an error', async () => {
    const { adminSignInAction } = await import('@/app/actions/auth');
    (adminSignInAction as any).mockResolvedValue({
      error: 'Invalid credentials',
    });

    const result = await adminSignIn('admin@gorentls.com', 'wrongpassword');

    expect(result.error).toBe('Invalid credentials');
    expect(result.data).toBeUndefined();
    expect(supabase.auth.setSession).not.toHaveBeenCalled();
  });

  it('adminSignIn forwards 3rd turnstileToken argument to adminSignInAction', async () => {
    const { adminSignInAction } = await import('@/app/actions/auth');
    (adminSignInAction as any).mockResolvedValue({
      success: true,
      data: {
        accessToken: 'tok-access',
        refreshToken: 'tok-refresh',
        userType: 'ADMIN',
        email: 'admin@gorentls.com',
        fullName: 'Admin User',
        userId: 'admin-id-123',
      },
    });

    const result = await adminSignIn('admin@gorentls.com', 'password123', 'cf-token-123');
    expect(result.error).toBeUndefined();
    expect(adminSignInAction).toHaveBeenCalledWith(
      'admin@gorentls.com',
      'password123',
      'cf-token-123'
    );
  });
});
