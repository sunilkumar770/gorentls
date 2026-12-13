import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockGetCurrentUser,
  mockFrom,
  mockRpc,
  mockRevalidatePath,
  mockSetupOwnerKycPayoutAccount,
} = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn(),
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockRevalidatePath: vi.fn(),
  mockSetupOwnerKycPayoutAccount: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getCurrentUser: (...args: any[]) => mockGetCurrentUser(...args),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: () => ({
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
  }),
}));

vi.mock('next/cache', () => ({
  revalidatePath: (...args: any[]) => mockRevalidatePath(...args),
}));

vi.mock('@/services/kycPayoutSetup', () => ({
  setupOwnerKycPayoutAccount: (...args: any[]) => mockSetupOwnerKycPayoutAccount(...args),
}));

import { approveOwnerKyc, rejectOwnerKyc } from '@/services/adminKycOrchestrator';
import {
  adminCancelBookingAction,
  resolveDisputeAction,
  updateBookingEnquiryStatusAction,
  getAdminDisputesAction,
  getAdminEnquiriesAction,
} from '@/app/actions/admin';

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_ID = '22222222-2222-4222-8222-222222222222';
const BOOKING_ID = '33333333-3333-4333-8333-333333333333';
const DISPUTE_ID = '44444444-4444-4444-8444-444444444444';
const ENQUIRY_ID = '55555555-5555-4555-8555-555555555555';

describe('Sprint 2 & 2.1: Admin Operations, Schema Parity & Unified KYC Orchestrator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue({
      id: ADMIN_ID,
      email: 'admin@gorentls.com',
      role: 'ADMIN',
    });
    mockSetupOwnerKycPayoutAccount.mockResolvedValue({
      success: true,
      contact_id: 'cont_123',
      fund_account_id: 'fa_456',
    });
  });

  it('(1) approveOwnerKyc updates only real Postgres tables and never writes users.kyc_status or owner_stores', async () => {
    const touchedTables: string[] = [];
    const userUpdates: any[] = [];

    mockFrom.mockImplementation((table: string) => {
      touchedTables.push(table);
      if (table === 'users') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { user_type: 'RENTER' }, error: null }),
            }),
          }),
          update: (payload: any) => {
            userUpdates.push(payload);
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      if (table === 'owner_kyc_applications') {
        return {
          update: () => ({
            eq: () => ({
              select: async () => ({ data: [{ id: 'kyc-1' }], error: null }),
            }),
          }),
        };
      }
      const makeUpdateChain = () => {
        const chain: any = {
          eq: () => chain,
          not: () => chain,
          then: (onFulfilled: any, onRejected: any) =>
            Promise.resolve({ error: null }).then(onFulfilled, onRejected),
        };
        return chain;
      };
      return {
        update: () => makeUpdateChain(),
        insert: async () => ({ error: null }),
      };
    });

    const res = await approveOwnerKyc(OWNER_ID, { id: ADMIN_ID, email: 'admin@gorentls.com' });
    expect(res.success).toBe(true);
    expect(res.payoutSetupStatus).toBe('READY');
    expect(res.contact_id).toBe('cont_123');
    expect(touchedTables).toEqual(
      expect.arrayContaining([
        'owner_kyc_applications',
        'user_profiles',
        'store_onboarding_profiles',
        'users',
        'notifications',
        'admin_audit_logs',
      ])
    );
    expect(touchedTables).not.toContain('owner_stores');
    expect(userUpdates[0]).toMatchObject({ user_type: 'OWNER' });
    expect(userUpdates[0]).not.toHaveProperty('kyc_status');
    expect(userUpdates[0]).not.toHaveProperty('is_verified');
  });

  it('(2) rejectOwnerKyc rejects short/empty reason and updates real KYC tables + audit log', async () => {
    await expect(
      rejectOwnerKyc(OWNER_ID, 'no', { id: ADMIN_ID, email: 'admin@gorentls.com' })
    ).rejects.toThrow();

    const touchedTables: string[] = [];
    const auditLogs: any[] = [];
    mockFrom.mockImplementation((table: string) => {
      touchedTables.push(table);
      if (table === 'owner_kyc_applications') {
        return {
          update: () => ({
            eq: () => ({
              select: async () => ({ data: [{ id: 'kyc-1' }], error: null }),
            }),
          }),
        };
      }
      const makeUpdateChain = () => {
        const chain: any = {
          eq: () => chain,
          not: () => chain,
          then: (onFulfilled: any, onRejected: any) =>
            Promise.resolve({ error: null }).then(onFulfilled, onRejected),
        };
        return chain;
      };
      return {
        update: () => makeUpdateChain(),
        insert: async (row: any) => {
          if (table === 'admin_audit_logs') auditLogs.push(row);
          return { error: null };
        },
      };
    });

    const res = await rejectOwnerKyc(OWNER_ID, 'Blurry PAN document', {
      id: ADMIN_ID,
      email: 'admin@gorentls.com',
    });
    expect(res.success).toBe(true);
    expect(touchedTables).not.toContain('owner_stores');
    expect(auditLogs[0]?.action).toBe('REJECT_KYC');
  });

  it('(3) adminCancelBookingAction blocks cancelling a COMPLETED booking', async () => {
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
      if (table === 'bookings') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: BOOKING_ID, status: 'COMPLETED', payment_status: 'PAID' },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    });

    const res = await adminCancelBookingAction(BOOKING_ID, 'Duplicate order', true);
    expect(res.error).toMatch(/Cannot cancel booking in status COMPLETED/i);
  });

  it('(4) adminCancelBookingAction checks existing refund_outbox before insert (never upserts with broken onConflict)', async () => {
    const outboxInserts: any[] = [];
    const outboxUpsertSpy = vi.fn();
    const auditLogs: any[] = [];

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
      if (table === 'bookings') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: BOOKING_ID,
                  status: 'CONFIRMED',
                  booking_status: 'CONFIRMED',
                  total_amount: 5000,
                  advance_amount: 1500,
                  razorpay_payment_id: 'pay_abc123',
                  payment_status: 'PAID',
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
                    maybeSingle: async () => ({ data: { id: BOOKING_ID }, error: null }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'refund_outbox') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                limit: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            }),
          }),
          insert: async (row: any) => {
            outboxInserts.push(row);
            return { error: null };
          },
          upsert: outboxUpsertSpy,
        };
      }
      if (table === 'admin_audit_logs') {
        return {
          insert: async (row: any) => {
            auditLogs.push(row);
            return { error: null };
          },
        };
      }
      return {};
    });

    const res = await adminCancelBookingAction(BOOKING_ID, 'Vehicle breakdown', true);
    expect(res.success).toBe(true);
    expect(outboxUpsertSpy).not.toHaveBeenCalled();
    expect(outboxInserts[0]).toMatchObject({
      booking_id: BOOKING_ID,
      payment_id: 'pay_abc123',
      amount: 1500,
      status: 'PENDING',
    });
    expect(auditLogs[0]?.action).toBe('ADMIN_CANCEL_BOOKING');
  });

  it('(5) resolveDisputeAction rejects concurrent double-resolution (0-row CAS miss) using real dispute_status enum', async () => {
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
      if (table === 'disputes') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: DISPUTE_ID, booking_id: BOOKING_ID, status: 'OPEN' },
                error: null,
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              in: () => ({
                select: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const res = await resolveDisputeAction({
      disputeId: DISPUTE_ID,
      resolution: 'RESOLVED_REFUND',
      ownerAmount: 0,
      renterAmount: 2000,
      resolutionNotes: 'Owner failed to hand over vehicle',
    });
    expect(res.error).toMatch(/already resolved concurrently/i);
  });

  it('(6) resolveDisputeAction maps RESOLVED_REFUND/RESOLVED_PAYOUT/RESOLVED_SPLIT to valid Postgres escrow_status enums', async () => {
    const escrowUpdates: string[] = [];

    for (const [resolution, expectedEscrow] of [
      ['RESOLVED_REFUND', 'REFUNDED'],
      ['RESOLVED_PAYOUT', 'READY_FOR_PAYOUT'],
      ['RESOLVED_SPLIT', 'PARTIALLY_REFUNDED'],
    ] as const) {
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
        if (table === 'disputes') {
          return {
            select: () => ({
              eq: () => ({
                single: async () => ({
                  data: { id: DISPUTE_ID, booking_id: BOOKING_ID, status: 'OPEN' },
                  error: null,
                }),
              }),
            }),
            update: () => ({
              eq: () => ({
                in: () => ({
                  select: () => ({
                    maybeSingle: async () => ({ data: { id: DISPUTE_ID }, error: null }),
                  }),
                }),
              }),
            }),
          };
        }
        if (table === 'bookings') {
          return {
            update: (payload: any) => {
              escrowUpdates.push(payload.escrow_status);
              return { eq: async () => ({ error: null }) };
            },
          };
        }
        if (table === 'admin_audit_logs') {
          return { insert: async () => ({ error: null }) };
        }
        return {};
      });

      const res = await resolveDisputeAction({
        disputeId: DISPUTE_ID,
        resolution,
        ownerAmount: 500,
        renterAmount: 500,
        resolutionNotes: `Valid settlement ${resolution}`,
      });
      expect(res.success).toBe(true);
      expect(escrowUpdates[escrowUpdates.length - 1]).toBe(expectedEscrow);
    }
  });

  it('(7) updateBookingEnquiryStatusAction updates status and writes audit log', async () => {
    const auditLogs: any[] = [];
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
      if (table === 'booking_enquiries') {
        return { update: () => ({ eq: async () => ({ error: null }) }) };
      }
      if (table === 'admin_audit_logs') {
        return {
          insert: async (row: any) => {
            auditLogs.push(row);
            return { error: null };
          },
        };
      }
      return {};
    });

    const res = await updateBookingEnquiryStatusAction(ENQUIRY_ID, 'CONTACTED');
    expect(res.success).toBe(true);
    expect(auditLogs[0]?.action).toBe('UPDATE_ENQUIRY_STATUS');
  });

  it('(8) getAdminDisputesAction & getAdminEnquiriesAction enforce assertAdmin BEFORE querying', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(null);
    const disputesRes = await getAdminDisputesAction(0, 20, 'OPEN');
    expect(disputesRes.error).toMatch(/Unauthorized/i);

    mockGetCurrentUser.mockResolvedValueOnce(null);
    const enquiriesRes = await getAdminEnquiriesAction(0, 20, 'PENDING');
    expect(enquiriesRes.error).toMatch(/Unauthorized/i);
  });

  it('(9) new Sprint 2 actions enforce assertAdmin BEFORE input validation', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(null);
    const res = await updateBookingEnquiryStatusAction('not-a-uuid', 'CONTACTED');
    expect(res.error).toMatch(/Unauthorized/i);
  });
});
