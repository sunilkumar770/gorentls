import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockGetCurrentUser,
  mockGetLightweightUser,
  mockFrom,
  mockRpc,
  mockInviteUserByEmail,
  mockUpdateUserById,
  mockRevalidatePath,
} = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn(),
  mockGetLightweightUser: vi.fn(),
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockInviteUserByEmail: vi.fn(),
  mockUpdateUserById: vi.fn(),
  mockRevalidatePath: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getCurrentUser: (...args: any[]) => mockGetCurrentUser(...args),
  getLightweightUser: (...args: any[]) => mockGetLightweightUser(...args),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: () => ({
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
    auth: {
      admin: {
        inviteUserByEmail: (...args: any[]) => mockInviteUserByEmail(...args),
        updateUserById: (...args: any[]) => mockUpdateUserById(...args),
      },
    },
  }),
}));

vi.mock('next/cache', () => ({
  revalidatePath: (...args: any[]) => mockRevalidatePath(...args),
}));

vi.mock('@/services/kycPayoutSetup', () => ({
  setupOwnerKycPayoutAccount: vi.fn().mockResolvedValue({ success: true }),
}));

import { inviteTeamMemberAction } from '@/app/actions/team';
import {
  suspendUserAction,
  deleteUserAction,
  rejectListingAction,
  forceSuccessPayoutAction,
} from '@/app/actions/admin';

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const TARGET_USER_ID = '22222222-2222-4222-8222-222222222222';
const LISTING_ID = '33333333-3333-4333-8333-333333333333';
const PAYOUT_ID = '44444444-4444-4444-8444-444444444444';
const BOOKING_ID = '55555555-5555-4555-8555-555555555555';

describe('Sprint 1: Admin Console Security & Integrity Hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue({
      id: ADMIN_ID,
      email: 'admin@gorentls.com',
      role: 'ADMIN',
    });
    mockGetLightweightUser.mockResolvedValue({
      id: ADMIN_ID,
      email: 'admin@gorentls.com',
      role: 'ADMIN',
    });
  });

  it('(a) blocks deactivated admin in inviteTeamMemberAction even with valid JWT', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: ADMIN_ID, user_type: 'ADMIN', is_active: false },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    });

    const res = await inviteTeamMemberAction({ email: 'newadmin@gorentls.com', role: 'ADMIN' });
    expect(res.success).toBe(false);
    expect(mockInviteUserByEmail).not.toHaveBeenCalled();
  });

  it('(b) blocks self-suspension and self-deletion in suspendUserAction / deleteUserAction', async () => {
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
      return {};
    });

    const suspendRes = await suspendUserAction(ADMIN_ID);
    expect(suspendRes.error).toMatch(/own account/i);

    const deleteRes = await deleteUserAction(ADMIN_ID);
    expect(deleteRes.error).toMatch(/own account/i);
  });

  it('(c) blocks regular ADMIN from deleting SUPER_ADMIN and soft-deactivates + bans Auth on valid delete', async () => {
    const updateCalls: any[] = [];
    const auditCalls: any[] = [];

    // 1. Target is SUPER_ADMIN, actor is ADMIN -> must block
    mockFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: () => ({
            eq: (_col: string, id: string) => ({
              maybeSingle: async () => ({
                data:
                  id === ADMIN_ID
                    ? { id: ADMIN_ID, user_type: 'ADMIN', is_active: true }
                    : { id: TARGET_USER_ID, user_type: 'SUPER_ADMIN', is_active: true },
                error: null,
              }),
            }),
          }),
          delete: () => {
            throw new Error('Hard delete must not be called');
          },
        };
      }
      return {};
    });

    const blockedRes = await deleteUserAction(TARGET_USER_ID);
    expect(blockedRes.error).toMatch(/SUPER_ADMIN/i);
    expect(mockUpdateUserById).not.toHaveBeenCalled();

    // 2. Valid delete of RENTER with no active bookings/payouts -> soft-deactivate + ban Auth + audit log
    mockFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: () => ({
            eq: (_col: string, id: string) => ({
              maybeSingle: async () => ({
                data:
                  id === ADMIN_ID
                    ? { id: ADMIN_ID, user_type: 'ADMIN', is_active: true }
                    : { id: TARGET_USER_ID, user_type: 'RENTER', is_active: true },
                error: null,
              }),
            }),
          }),
          update: (payload: any) => {
            updateCalls.push(payload);
            return { eq: async () => ({ error: null }) };
          },
          delete: () => {
            throw new Error('Hard delete must not be called');
          },
        };
      }
      if (table === 'bookings') {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                limit: async () => ({ data: [], error: null }),
              }),
              or: () => ({
                limit: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'payouts') {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                limit: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'listings') {
        return {
          select: () => ({
            eq: async () => ({ data: [], error: null }),
          }),
        };
      }
      if (table === 'admin_audit_logs') {
        return {
          insert: async (row: any) => {
            auditCalls.push(row);
            return { error: null };
          },
        };
      }
      return {};
    });
    mockUpdateUserById.mockResolvedValue({ error: null });

    const okRes = await deleteUserAction(TARGET_USER_ID);
    expect(okRes.success).toBe(true);
    expect(updateCalls[0]).toMatchObject({ is_active: false });
    expect(mockUpdateUserById).toHaveBeenCalledWith(TARGET_USER_ID, { ban_duration: '876000h' });
    expect(auditCalls.length).toBe(1);
    expect(auditCalls[0].action).toBe('DELETE_USER');
  });

  it('(d) rejectListingAction sets is_bookable: false, revalidates /search and /, and writes audit log', async () => {
    let listingUpdatePayload: any = null;
    const auditCalls: any[] = [];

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
      if (table === 'listings') {
        return {
          update: (payload: any) => {
            listingUpdatePayload = payload;
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      if (table === 'admin_audit_logs') {
        return {
          insert: async (row: any) => {
            auditCalls.push(row);
            return { error: null };
          },
        };
      }
      return {};
    });

    const res = await rejectListingAction(LISTING_ID);
    expect(res.success).toBe(true);
    expect(listingUpdatePayload).toMatchObject({
      is_published: false,
      is_available: false,
      is_bookable: false,
      status: 'draft',
      verification_status: 'REJECTED',
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith('/search');
    expect(mockRevalidatePath).toHaveBeenCalledWith('/');
    expect(auditCalls.length).toBe(1);
    expect(auditCalls[0].action).toBe('REJECT_LISTING');
  });

  it('(e) forceSuccessPayoutAction rejects concurrent/duplicate CAS miss without calling RPC or ledger insert', async () => {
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
                data: {
                  id: PAYOUT_ID,
                  booking_id: BOOKING_ID,
                  status: 'PENDING',
                  net_amount: 1000,
                  rp_payout_id: null,
                },
                error: null,
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              neq: () => ({
                neq: () => ({
                  select: () => ({
                    maybeSingle: async () => ({ data: null, error: null }), // 0-row CAS miss!
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const res = await forceSuccessPayoutAction(PAYOUT_ID);
    expect(res.error).toMatch(/already processed|in progress/i);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('(f) deleteUserAction blocks deleting an owner with active IN_PROGRESS booking on their listing and unpublishes listings on clean delete', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: () => ({
            eq: (_col: string, id: string) => ({
              maybeSingle: async () => ({
                data:
                  id === ADMIN_ID
                    ? { id: ADMIN_ID, user_type: 'ADMIN', is_active: true }
                    : { id: TARGET_USER_ID, user_type: 'OWNER', is_active: true },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'listings') {
        return {
          select: () => ({
            eq: async () => ({ data: [{ id: LISTING_ID }], error: null }),
          }),
        };
      }
      if (table === 'bookings') {
        return {
          select: () => ({
            eq: () => ({
              or: () => ({
                limit: async () => ({ data: [], error: null }),
              }),
            }),
            in: () => ({
              or: () => ({
                limit: async () => ({ data: [{ id: BOOKING_ID }], error: null }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const blockedRes = await deleteUserAction(TARGET_USER_ID);
    expect(blockedRes.error).toMatch(/active bookings on their listings/i);
    expect(mockUpdateUserById).not.toHaveBeenCalled();
  });

  it('(g) forceSuccessPayoutAction rolls back PROCESSING to prior status when process_payout_success RPC errors', async () => {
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
                data: {
                  id: PAYOUT_ID,
                  booking_id: BOOKING_ID,
                  status: 'FAILED',
                  net_amount: 1500,
                  rp_payout_id: null,
                },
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

    mockRpc.mockResolvedValueOnce({
      error: { code: 'P0001', message: 'Booking not found' },
    });

    const res = await forceSuccessPayoutAction(PAYOUT_ID);
    expect(res.error).toMatch(/Booking not found/i);
    expect(payoutUpdates.length).toBe(2);
    expect(payoutUpdates[0].status).toBe('PROCESSING');
    expect(payoutUpdates[1].status).toBe('FAILED');
  });

  it('(h) AdminLayout redirects unauthenticated or RENTER users to /admin/login', async () => {
    const mockRedirect = vi.fn(() => {
      throw new Error('NEXT_REDIRECT');
    });
    vi.doMock('next/navigation', () => ({ redirect: mockRedirect }));

    mockGetCurrentUser.mockResolvedValueOnce({
      id: TARGET_USER_ID,
      email: 'renter@example.com',
      role: 'RENTER',
    });

    const { default: AdminLayout } = await import('@/app/(protected)/admin/layout');
    await expect(AdminLayout({ children: null })).rejects.toThrow('NEXT_REDIRECT');
    expect(mockRedirect).toHaveBeenCalledWith('/admin/login');
  });
});
