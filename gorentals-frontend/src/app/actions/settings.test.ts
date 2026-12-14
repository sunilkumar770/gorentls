import { describe, it, expect, vi, beforeEach } from 'vitest';
import { updateAutoApproveAction } from './settings';
import { generateTestJWT } from '../../../__tests__/helpers/mockHarness';
import { revalidatePath } from 'next/cache';

const VALID_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';
const USER_ID = '11111111-2222-3333-4444-555555555555';

// Mock cookies
const mockCookieStore = {
  get: vi.fn(),
};

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => mockCookieStore),
  headers: vi.fn(async () => new Map()),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

const mockUserUpsert = vi.fn();
const mockAdminUpsert = vi.fn();

vi.mock('@/lib/supabase', () => ({
  getSupabaseServerClient: vi.fn(() => ({
    from: vi.fn((table: string) => {
      if (table === 'user_settings') {
        return {
          upsert: (...args: any[]) => mockUserUpsert(...args),
        };
      }
      return { upsert: vi.fn() };
    }),
  })),
  getSupabaseAdminClient: vi.fn(() => ({
    from: vi.fn((table: string) => {
      if (table === 'users') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({ data: { id: USER_ID, is_active: true }, error: null })),
            })),
          })),
        };
      }
      if (table === 'user_settings') {
        return {
          upsert: (...args: any[]) => mockAdminUpsert(...args),
        };
      }
      if (table === 'user_profiles') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({ data: { kyc_status: 'APPROVED' }, error: null })),
            })),
          })),
        };
      }
      return {
        upsert: vi.fn(),
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            order: vi.fn(() => ({
              limit: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: null, error: null })),
              })),
            })),
            eq: vi.fn(() => ({
              limit: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: null, error: null })),
              })),
            })),
          })),
        })),
      };
    }),
  })),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    from: vi.fn((table: string) => {
      if (table === 'user_settings') {
        return {
          upsert: (...args: any[]) => mockAdminUpsert(...args),
        };
      }
      return { upsert: vi.fn() };
    }),
  })),
}));

describe('updateAutoApproveAction Regression & Schema Alignment Tests', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_JWT_SECRET', VALID_SECRET);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key');
    vi.clearAllMocks();

    // Default valid token
    const token = generateTestJWT(
      { sub: USER_ID, userType: 'OWNER', email: 'owner@example.com' },
      VALID_SECRET
    );
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'gorentals_token' || name === 'token') {
        return { value: token };
      }
      return undefined;
    });
  });

  describe('R2 & R3: Success Cases & Schema Alignment', () => {
    it('should successfully enable auto-approve bookings without updated_at column in upsert payload', async () => {
      mockUserUpsert.mockResolvedValueOnce({ data: null, error: null });

      const result = await updateAutoApproveAction(true);

      expect(result).toEqual({ success: true, autoApprove: true });
      expect(mockUserUpsert).toHaveBeenCalledTimes(1);

      const [payload, options] = mockUserUpsert.mock.calls[0];
      expect(payload).toEqual({
        user_id: USER_ID,
        auto_approve_bookings: true,
      });
      // Explicitly assert updated_at is NOT in the payload to prevent PostgreSQL schema mismatch
      expect(payload).not.toHaveProperty('updated_at');
      expect(options).toEqual({ onConflict: 'user_id' });

      expect(revalidatePath).toHaveBeenCalledWith('/owner');
      expect(revalidatePath).toHaveBeenCalledWith('/owner/listings');
      expect(revalidatePath).toHaveBeenCalledWith('/dashboard');
    });

    it('should successfully disable auto-approve bookings without updated_at column in upsert payload', async () => {
      mockUserUpsert.mockResolvedValueOnce({ data: null, error: null });

      const result = await updateAutoApproveAction(false);

      expect(result).toEqual({ success: true, autoApprove: false });
      expect(mockUserUpsert).toHaveBeenCalledTimes(1);

      const [payload, options] = mockUserUpsert.mock.calls[0];
      expect(payload).toEqual({
        user_id: USER_ID,
        auto_approve_bookings: false,
      });
      expect(payload).not.toHaveProperty('updated_at');
      expect(options).toEqual({ onConflict: 'user_id' });
    });

    it('should fall back to admin client if user-scoped client encounters RLS restriction', async () => {
      // User client fails due to RLS
      mockUserUpsert.mockResolvedValueOnce({
        data: null,
        error: { message: 'new row violates row-level security policy for table "user_settings"' },
      });
      // Admin client succeeds
      mockAdminUpsert.mockResolvedValueOnce({ data: null, error: null });

      const result = await updateAutoApproveAction(true);

      expect(result).toEqual({ success: true, autoApprove: true });
      expect(mockUserUpsert).toHaveBeenCalledTimes(1);
      expect(mockAdminUpsert).toHaveBeenCalledTimes(1);

      const [adminPayload, adminOptions] = mockAdminUpsert.mock.calls[0];
      expect(adminPayload).toEqual({
        user_id: USER_ID,
        auto_approve_bookings: true,
      });
      expect(adminPayload).not.toHaveProperty('updated_at');
      expect(adminOptions).toEqual({ onConflict: 'user_id' });
    });
  });

  describe('R2 & R3: Database Error Containment', () => {
    it('should contain database errors and never leak raw SQL or PostgREST error messages to caller', async () => {
      const rawDbError = 'PGRST204: column "updated_at" does not exist in public.user_settings';
      mockUserUpsert.mockResolvedValueOnce({
        data: null,
        error: { message: rawDbError, details: 'Fatal relation violation' },
      });
      mockAdminUpsert.mockResolvedValueOnce({
        data: null,
        error: { message: rawDbError, details: 'Fatal relation violation' },
      });

      const result = await updateAutoApproveAction(true);

      expect(result).toEqual({
        error: 'UPDATE_FAILED',
        message: 'Failed to update instant booking preference. Retry available.',
      });
      expect(result.message).not.toContain('PGRST');
      expect(result.message).not.toContain('updated_at');
      expect(result.message).not.toContain('column');
      expect(result.message).not.toContain('public.user_settings');
    });

    it('should gracefully handle unexpected thrown exceptions without crashing', async () => {
      mockUserUpsert.mockRejectedValueOnce(new Error('Network socket closed abruptly'));

      const result = await updateAutoApproveAction(true);

      expect(result).toEqual({
        error: 'UPDATE_FAILED',
        message: 'Failed to update instant booking preference. Retry available.',
      });
      expect(result.message).not.toContain('Network socket');
    });

    it('should return UPDATE_FAILED when user client fails and admin fallback throws an exception', async () => {
      mockUserUpsert.mockResolvedValueOnce({
        data: null,
        error: { message: 'RLS blocked' },
      });
      mockAdminUpsert.mockRejectedValueOnce(new Error('Admin connection timeout'));

      const result = await updateAutoApproveAction(true);

      expect(result).toEqual({
        error: 'UPDATE_FAILED',
        message: 'Failed to update instant booking preference. Retry available.',
      });
    });

    it('should return UPDATE_FAILED when SUPABASE_SERVICE_ROLE_KEY is missing and user client fails', async () => {
      vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
      mockUserUpsert.mockResolvedValueOnce({
        data: null,
        error: { message: 'RLS blocked' },
      });

      const result = await updateAutoApproveAction(true);

      expect(result).toEqual({
        error: 'UPDATE_FAILED',
        message: 'Failed to update instant booking preference. Retry available.',
      });
      expect(mockAdminUpsert).not.toHaveBeenCalled();
    });

    it('should coerce truthy and falsy values to strict boolean in payload and return value', async () => {
      mockUserUpsert.mockResolvedValue({ data: null, error: null });

      const resTruthy = await updateAutoApproveAction(1 as any);
      expect(resTruthy).toEqual({ success: true, autoApprove: true });
      expect(mockUserUpsert).toHaveBeenLastCalledWith(
        { user_id: USER_ID, auto_approve_bookings: true },
        { onConflict: 'user_id' }
      );

      const resFalsy = await updateAutoApproveAction(0 as any);
      expect(resFalsy).toEqual({ success: true, autoApprove: false });
      expect(mockUserUpsert).toHaveBeenLastCalledWith(
        { user_id: USER_ID, auto_approve_bookings: false },
        { onConflict: 'user_id' }
      );
    });
  });

  describe('R2 & R3: Session Expiry Rejection', () => {
    it('should return SESSION_EXPIRED when auth cookie is completely missing', async () => {
      mockCookieStore.get.mockReturnValue(undefined);

      const result = await updateAutoApproveAction(true);

      expect(result).toEqual({
        error: 'SESSION_EXPIRED',
        message: 'Your session has expired. Please sign in again.',
      });
      expect(mockUserUpsert).not.toHaveBeenCalled();
      expect(mockAdminUpsert).not.toHaveBeenCalled();
    });

    it('should return SESSION_EXPIRED when JWT token is expired', async () => {
      const expiredToken = generateTestJWT(
        {
          sub: USER_ID,
          userType: 'OWNER',
          expSeconds: Math.floor(Date.now() / 1000) - 300, // expired 5 minutes ago
        },
        VALID_SECRET
      );
      mockCookieStore.get.mockImplementation((name: string) => {
        if (name === 'gorentals_token' || name === 'token') {
          return { value: expiredToken };
        }
        return undefined;
      });

      const result = await updateAutoApproveAction(true);

      expect(result).toEqual({
        error: 'SESSION_EXPIRED',
        message: 'Your session has expired. Please sign in again.',
      });
      expect(mockUserUpsert).not.toHaveBeenCalled();
    });

    it('should return SESSION_EXPIRED when JWT token signature is forged or invalid', async () => {
      const forgedToken = generateTestJWT(
        { sub: USER_ID, userType: 'OWNER' },
        'attacker-invalid-secret-key-32-chars!'
      );
      mockCookieStore.get.mockImplementation((name: string) => {
        if (name === 'gorentals_token' || name === 'token') {
          return { value: forgedToken };
        }
        return undefined;
      });

      const result = await updateAutoApproveAction(true);

      expect(result).toEqual({
        error: 'SESSION_EXPIRED',
        message: 'Your session has expired. Please sign in again.',
      });
      expect(mockUserUpsert).not.toHaveBeenCalled();
    });
  });
});
