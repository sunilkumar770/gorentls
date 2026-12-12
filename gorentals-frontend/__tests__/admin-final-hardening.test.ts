import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const {
  mockGetCurrentUser,
  mockFrom,
  mockRpc,
  mockUpdateUserById,
  mockRevalidatePath,
  mockVerifyAndParseToken,
  mockIsTokenExpired,
} = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn(),
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockUpdateUserById: vi.fn(),
  mockRevalidatePath: vi.fn(),
  mockVerifyAndParseToken: vi.fn(),
  mockIsTokenExpired: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getCurrentUser: (...args: any[]) => mockGetCurrentUser(...args),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: () => ({
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
    auth: {
      admin: {
        updateUserById: (...args: any[]) => mockUpdateUserById(...args),
      },
    },
  }),
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => ({
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
  }),
}));

vi.mock('@/utils/jwt', () => ({
  verifyAndParseToken: (...args: any[]) => mockVerifyAndParseToken(...args),
  isTokenExpired: (...args: any[]) => mockIsTokenExpired(...args),
}));

vi.mock('@/utils/rateLimiter', () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ isBlocked: false }),
}));

vi.mock('next/cache', () => ({
  revalidatePath: (...args: any[]) => mockRevalidatePath(...args),
}));

vi.mock('@/services/kycPayoutSetup', () => ({
  setupOwnerKycPayoutAccount: vi.fn().mockResolvedValue({ success: true }),
}));

import { resolveAuthenticatedAdmin } from '@/lib/compliance/server-auth';
import {
  approveListingAction,
  deleteUserAction,
  auditLedgerAction,
  forceSuccessPayoutAction,
} from '@/app/actions/admin';

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const TARGET_ID = '22222222-2222-4222-8222-222222222222';
const BOOKING_ID = '33333333-3333-4333-8333-333333333333';
const PAYOUT_ID = '44444444-4444-4444-8444-444444444444';

describe('Admin & Compliance Final Hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsTokenExpired.mockReturnValue(false);
    mockGetCurrentUser.mockResolvedValue({
      id: ADMIN_ID,
      email: 'admin@gorentls.com',
      role: 'ADMIN',
    });
  });

  it('(1) resolveAuthenticatedAdmin rejects deactivated admin (is_active: false) with 403', async () => {
    mockVerifyAndParseToken.mockResolvedValueOnce({
      sub: ADMIN_ID,
      email: 'admin@gorentls.com',
      app_metadata: { role: 'ADMIN' },
    });
    mockFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: ADMIN_ID, user_type: 'ADMIN', email: 'admin@gorentls.com', is_active: false },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    });

    const req = new NextRequest('https://www.gorentls.com/api/admin/compliance/queue', {
      headers: { Authorization: 'Bearer valid-jwt' },
    });
    const res = await resolveAuthenticatedAdmin(req);
    expect(res.context).toBeNull();
    expect(res.errorResponse?.status).toBe(403);
  });

  it('(2) resolveAuthenticatedAdmin fails closed when DB user is absent even if JWT has app_metadata.role=ADMIN', async () => {
    mockVerifyAndParseToken.mockResolvedValueOnce({
      sub: ADMIN_ID,
      email: 'ghost@gorentls.com',
      app_metadata: { role: 'ADMIN' },
    });
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    }));

    const req = new NextRequest('https://www.gorentls.com/api/admin/compliance/queue', {
      headers: { Authorization: 'Bearer ghost-jwt' },
    });
    const res = await resolveAuthenticatedAdmin(req);
    expect(res.context).toBeNull();
    expect(res.errorResponse?.status).toBe(403);
  });

  it('(3) approveListingAction checks assertAdmin BEFORE UUID validation for unauthenticated callers', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(null);
    const res = await approveListingAction('not-a-uuid');
    expect(res.error).toMatch(/Unauthorized/i);
  });

  it('(4) deleteUserAction fails loudly when Supabase Auth ban fails', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: () => ({
            eq: (_c: string, id: string) => ({
              maybeSingle: async () => ({
                data:
                  id === ADMIN_ID
                    ? { id: ADMIN_ID, user_type: 'ADMIN', is_active: true }
                    : { id: TARGET_ID, user_type: 'RENTER', is_active: true },
                error: null,
              }),
            }),
          }),
          update: () => ({ eq: async () => ({ error: null }) }),
        };
      }
      if (table === 'bookings') {
        return { select: () => ({ eq: () => ({ or: () => ({ limit: async () => ({ data: [], error: null }) }) }) }) };
      }
      if (table === 'listings') {
        return { select: () => ({ eq: async () => ({ data: [], error: null }) }) };
      }
      if (table === 'payouts') {
        return { select: () => ({ eq: () => ({ in: () => ({ limit: async () => ({ data: [], error: null }) }) }) }) };
      }
      return {};
    });
    mockUpdateUserById.mockResolvedValueOnce({ error: { message: 'Auth service unavailable' } });

    const res = await deleteUserAction(TARGET_ID);
    expect(res.error).toMatch(/failed to ban Auth identity/i);
  });

  it('(5) auditLedgerAction delegates global audit to check_ledger_imbalances RPC and uses integer paise for single booking', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: ADMIN_ID, user_type: 'ADMIN', is_active: true },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'ledger_transactions') {
        return {
          select: () => ({
            eq: async () => ({
              data: [
                { booking_id: BOOKING_ID, direction: 'DEBIT', amount: 0.1 },
                { booking_id: BOOKING_ID, direction: 'DEBIT', amount: 0.2 },
                { booking_id: BOOKING_ID, direction: 'CREDIT', amount: 0.3 },
              ],
              error: null,
            }),
          }),
        };
      }
      return {};
    });

    // Single booking: 0.1 + 0.2 === 0.3 in exact paise (10 + 20 === 30)
    const singleRes = await auditLedgerAction(BOOKING_ID);
    expect(singleRes.success).toBe(true);
    expect(singleRes.balanced).toBe(true);

    // Global audit: calls check_ledger_imbalances RPC
    mockRpc.mockResolvedValueOnce({ data: [], error: null });
    const globalRes = await auditLedgerAction();
    expect(mockRpc).toHaveBeenCalledWith('check_ledger_imbalances');
    expect(globalRes.success).toBe(true);
  });

  it('(6) forceSuccessPayoutAction fails closed and rolls back PROCESSING even on PGRST202 (no non-atomic fallback)', async () => {
    const payoutUpdates: any[] = [];
    mockFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: ADMIN_ID, user_type: 'ADMIN', is_active: true },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'payouts') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: PAYOUT_ID, booking_id: BOOKING_ID, status: 'PENDING', net_amount: 1000, rp_payout_id: null },
                error: null,
              }),
            }),
          }),
          update: (payload: any) => {
            payoutUpdates.push(payload);
            return {
              eq: () => ({
                neq: () => ({
                  neq: () => ({
                    select: () => ({
                      maybeSingle: async () => ({ data: { id: PAYOUT_ID }, error: null }),
                    }),
                  }),
                }),
                eq: async () => ({ error: null }),
              }),
            };
          },
        };
      }
      return {};
    });
    mockRpc.mockResolvedValueOnce({ error: { code: 'PGRST202', message: 'RPC missing' } });

    const res = await forceSuccessPayoutAction(PAYOUT_ID);
    expect(res.error).toMatch(/RPC missing/i);
    expect(payoutUpdates.map((u) => u.status)).toEqual(['PROCESSING', 'PENDING']);
  });
});
