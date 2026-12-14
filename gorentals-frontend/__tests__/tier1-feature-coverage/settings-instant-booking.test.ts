import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateTestJWT } from '../helpers/mockHarness';
import { updateAutoApproveAction } from '@/app/actions/settings';
import { buildViewer, getShellRoleBadge } from '@/lib/roleResolver';
import { revalidatePath } from 'next/cache';

const VALID_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';
const OWNER_ID = '11111111-1111-4111-a111-111111111111';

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

// Mock PostgREST builder
const mockFromHandler = vi.fn();
const mockAdminFromHandler = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    from: (...args: any[]) => mockAdminFromHandler(...args),
  })),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseServerClient: vi.fn(() => ({
    from: (...args: any[]) => mockFromHandler(...args),
  })),
  getSupabaseAdminClient: vi.fn(() => ({
    from: (...args: any[]) => mockAdminFromHandler(...args),
  })),
  supabase: {
    from: (...args: any[]) => mockFromHandler(...args),
  },
}));

describe('Tier 1: Feature Coverage — Shell Badge Resolution & Instant Booking Settings', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_JWT_SECRET', VALID_SECRET);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key');
    vi.clearAllMocks();
  });

  const setupAuthCookie = (sub: string, userType: 'OWNER' | 'RENTER' | 'ADMIN', expSeconds?: number) => {
    const token = generateTestJWT({ sub, userType, email: `${sub}@example.com`, expSeconds }, VALID_SECRET);
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'gorentals_token' || name === 'token') {
        return { value: token };
      }
      return undefined;
    });
    return token;
  };

  describe('1. Shell Badge Resolution on /owner', () => {
    it('1.1 should resolve badge to "Owner" on /owner routes for verified owner with listings', () => {
      const viewer = buildViewer(
        { id: OWNER_ID, role: 'OWNER', userType: 'OWNER', isVerified: true, listingCount: 3 },
        '/owner'
      );
      expect(viewer.shellBadge).toBe('Owner');
      expect(viewer.activeMode).toBe('OWNER');
    });

    it('1.2 should resolve badge to "Owner" on /owner routes even if listingCount is not loaded', () => {
      const viewer = buildViewer(
        { id: OWNER_ID, role: 'OWNER', userType: 'OWNER', isVerified: true, listingCount: undefined },
        '/owner'
      );
      expect(viewer.shellBadge).toBe('Owner');
      expect(viewer.activeMode).toBe('OWNER');
    });

    it('1.3 should resolve badge to "Owner" on nested owner routes (/owner/listings, /owner/bookings)', () => {
      const viewerListings = buildViewer(
        { id: OWNER_ID, role: 'OWNER', userType: 'OWNER', isVerified: true },
        '/owner/listings'
      );
      expect(viewerListings.shellBadge).toBe('Owner');

      const viewerBookings = buildViewer(
        { id: OWNER_ID, role: 'OWNER', userType: 'OWNER', isVerified: true },
        '/owner/bookings'
      );
      expect(viewerBookings.shellBadge).toBe('Owner');
    });

    it('1.4 should resolve badge to "Admin" on /owner routes for admin users', () => {
      const viewer = buildViewer(
        { id: OWNER_ID, role: 'ADMIN', userType: 'ADMIN', isVerified: true },
        '/owner'
      );
      expect(viewer.shellBadge).toBe('Admin');
    });
  });

  describe('2. Instant Booking Settings Persistence (updateAutoApproveAction)', () => {
    it('2.1 should toggle Instant Booking ON and persist without updated_at column', async () => {
      setupAuthCookie(OWNER_ID, 'OWNER');

      let capturedPayload: any = null;
      mockFromHandler.mockImplementation((table: string) => {
        if (table === 'user_settings') {
          return {
            upsert: vi.fn((payload) => {
              capturedPayload = payload;
              return Promise.resolve({ data: null, error: null });
            }),
          };
        }
        return {};
      });

      mockAdminFromHandler.mockImplementation((table: string) => {
        if (table === 'users') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: { id: OWNER_ID, is_active: true }, error: null })),
              })),
            })),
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
      });

      const res = await updateAutoApproveAction(true);

      expect(res).toEqual({ success: true, autoApprove: true });
      expect(capturedPayload).not.toBeNull();
      expect(capturedPayload.user_id).toBe(OWNER_ID);
      expect(capturedPayload.auto_approve_bookings).toBe(true);
      expect(capturedPayload.updated_at).toBeUndefined();
      expect(revalidatePath).toHaveBeenCalledWith('/owner');
      expect(revalidatePath).toHaveBeenCalledWith('/owner/listings');
      expect(revalidatePath).toHaveBeenCalledWith('/dashboard');
    });

    it('2.2 should toggle Instant Booking OFF and persist without updated_at column', async () => {
      setupAuthCookie(OWNER_ID, 'OWNER');

      let capturedPayload: any = null;
      mockFromHandler.mockImplementation((table: string) => {
        if (table === 'user_settings') {
          return {
            upsert: vi.fn((payload) => {
              capturedPayload = payload;
              return Promise.resolve({ data: null, error: null });
            }),
          };
        }
        return {};
      });

      const res = await updateAutoApproveAction(false);

      expect(res).toEqual({ success: true, autoApprove: false });
      expect(capturedPayload.user_id).toBe(OWNER_ID);
      expect(capturedPayload.auto_approve_bookings).toBe(false);
      expect(capturedPayload.updated_at).toBeUndefined();
    });

    it('2.3 should fall back to service role admin client if user-scoped RLS rejects upsert', async () => {
      setupAuthCookie(OWNER_ID, 'OWNER');

      mockFromHandler.mockImplementation((table: string) => {
        if (table === 'user_settings') {
          return {
            upsert: vi.fn().mockResolvedValue({
              data: null,
              error: { message: 'permission denied for table user_settings', code: '42501' },
            }),
          };
        }
        return {};
      });

      let adminPayload: any = null;
      mockAdminFromHandler.mockImplementation((table: string) => {
        if (table === 'users') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: { id: OWNER_ID, is_active: true }, error: null })),
              })),
            })),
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
        if (table === 'user_settings') {
          return {
            upsert: vi.fn((payload) => {
              adminPayload = payload;
              return Promise.resolve({ data: null, error: null });
            }),
          };
        }
        return {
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
      });

      const res = await updateAutoApproveAction(true);

      expect(res).toEqual({ success: true, autoApprove: true });
      expect(adminPayload.user_id).toBe(OWNER_ID);
      expect(adminPayload.auto_approve_bookings).toBe(true);
      expect(adminPayload.updated_at).toBeUndefined();
    });

    it('2.4 should reject request when session is expired or cookie is missing', async () => {
      mockCookieStore.get.mockReturnValue(undefined);

      const noCookieRes = await updateAutoApproveAction(true);
      expect(noCookieRes).toEqual({
        error: 'SESSION_EXPIRED',
        message: 'Your session has expired. Please sign in again.',
      });

      setupAuthCookie(OWNER_ID, 'OWNER', -3600);
      const expiredRes = await updateAutoApproveAction(true);
      expect(expiredRes).toEqual({
        error: 'SESSION_EXPIRED',
        message: 'Your session has expired. Please sign in again.',
      });
    });

    it('2.5 should contain database errors and never expose raw SQL to user', async () => {
      setupAuthCookie(OWNER_ID, 'OWNER');

      mockFromHandler.mockImplementation((table: string) => {
        if (table === 'user_settings') {
          return {
            upsert: vi.fn().mockResolvedValue({
              data: null,
              error: { message: 'relation "user_settings" does not exist', code: '42P01' },
            }),
          };
        }
        return {};
      });

      mockAdminFromHandler.mockImplementation((table: string) => {
        if (table === 'users') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: { id: OWNER_ID, is_active: true }, error: null })),
              })),
            })),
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
        if (table === 'user_settings') {
          return {
            upsert: vi.fn().mockResolvedValue({
              data: null,
              error: { message: 'relation "user_settings" does not exist', code: '42P01' },
            }),
          };
        }
        return {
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
      });

      const res = await updateAutoApproveAction(true);
      expect(res).toEqual({
        error: 'UPDATE_FAILED',
        message: 'Failed to update instant booking preference. Retry available.',
      });
      expect(res.error).not.toContain('42P01');
      expect(res.message).not.toContain('relation');
    });

    it('2.6 should reject enabling Instant Booking when owner KYC is not APPROVED', async () => {
      setupAuthCookie(OWNER_ID, 'OWNER');

      mockAdminFromHandler.mockImplementation((table: string) => {
        if (table === 'users') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: { id: OWNER_ID, is_active: true }, error: null })),
              })),
            })),
          };
        }
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({ data: null, error: null })),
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
      });

      const res = await updateAutoApproveAction(true);
      expect(res.error).toBe('KYC_REQUIRED');
    });
  });
});
