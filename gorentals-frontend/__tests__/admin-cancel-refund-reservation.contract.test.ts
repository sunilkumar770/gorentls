/** @vitest-environment node */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { state, mockGetCurrentUser, mockFrom, mockRpc, mockRevalidatePath } = vi.hoisted(() => {
  const state = {
    booking: null as Record<string, any> | null,
    payments: [] as Record<string, any>[],
    refund_outbox: [] as Record<string, any>[],
    audit_logs: [] as Record<string, any>[],
    failOutboxInsert: false,
    rpcCalls: [] as Array<{ name: string; args: Record<string, any> }>,
  };

  const mockGetCurrentUser = vi.fn(async () => ({
    id: '00000000-0000-4000-a000-000000000901',
    email: 'admin@example.invalid',
    role: 'ADMIN',
  }));
  const mockRevalidatePath = vi.fn();

  const mockFrom = vi.fn((table: string) => ({
    select: () => ({
      eq: (_col: string, val: any) => {
        const b: any = {
          maybeSingle: async () => {
            if (table === 'users') {
              return {
                data: { id: '00000000-0000-4000-a000-000000000901', user_type: 'ADMIN', is_active: true },
                error: null,
              };
            }
            return { data: null, error: null };
          },
          single: async () => {
            if (table === 'bookings' && state.booking && state.booking.id === val) {
              return { data: { ...state.booking }, error: null };
            }
            return { data: null, error: { message: 'not found' } };
          },
          eq: () => ({
            limit: () => ({
              maybeSingle: async () => ({
                data: state.refund_outbox[0] ?? null,
                error: null,
              }),
            }),
          }),
        };
        return b;
      },
    }),
    update: (patch: Record<string, any>) => ({
      eq: () => ({
        neq: () => ({
          neq: () => ({
            select: () => ({
              maybeSingle: async () => {
                if (table === 'bookings' && state.booking && state.booking.status !== 'CANCELLED') {
                  Object.assign(state.booking, patch);
                  return { data: { id: state.booking.id }, error: null };
                }
                return { data: null, error: null };
              },
            }),
          }),
        }),
      }),
    }),
    insert: async (row: Record<string, any>) => {
      if (table === 'refund_outbox') {
        if (state.failOutboxInsert) {
          return { error: { message: 'simulated outbox insert failure' } };
        }
        state.refund_outbox.push({ ...row, id: `ob-${state.refund_outbox.length + 1}` });
        return { error: null };
      }
      if (table === 'audit_logs') {
        state.audit_logs.push(row);
        return { error: null };
      }
      return { error: null };
    },
  }));

  const mockRpc = vi.fn(async (name: string, args: Record<string, any>) => {
    state.rpcCalls.push({ name, args });
    if (name === 'admin_cancel_booking_and_reserve_refund') {
      if (!state.booking || state.booking.id !== args.p_booking_id) {
        return { data: [{ applied: false, reason: 'BOOKING_NOT_FOUND', outbox_id: null, reserved_paise: 0 }], error: null };
      }
      const existingByKey = state.refund_outbox.find(
        (r) => r.idempotency_key === args.p_idempotency_key
      );
      if (existingByKey) {
        return {
          data: [{
            applied: true,
            reason: 'IDEMPOTENT_REPLAY',
            outbox_id: existingByKey.id,
            reserved_paise: Math.round(Number(existingByKey.amount) * 100),
          }],
          error: null,
        };
      }
      if (state.booking.status === 'CANCELLED' || state.booking.status === 'COMPLETED') {
        return { data: [{ applied: false, reason: 'BOOKING_NOT_CANCELLABLE', outbox_id: null, reserved_paise: 0 }], error: null };
      }
      if (state.failOutboxInsert) {
        // Atomic rollback: booking MUST remain uncancelled!
        return { data: null, error: { message: 'simulated outbox insert failure' } };
      }
      let outboxId: string | null = null;
      let reservedPaise = 0;
      if (args.p_enqueue_refund) {
        const capturedPaise = state.payments
          .filter((p) => p.booking_id === args.p_booking_id && String(p.status).toUpperCase() === 'CAPTURED')
          .reduce((sum, p) => sum + Math.round(Number(p.amount) * 100), 0);
        const committedPaise = state.refund_outbox
          .filter((r) => ['PENDING', 'PROCESSING', 'COMPLETED'].includes(r.status))
          .reduce((sum, r) => sum + Math.round(Number(r.amount) * 100), 0);
        reservedPaise = Math.max(0, capturedPaise - committedPaise);
        if (reservedPaise > 0) {
          outboxId = `ob-${state.refund_outbox.length + 1}`;
          state.refund_outbox.push({
            id: outboxId,
            booking_id: args.p_booking_id,
            payment_id: state.payments[0]?.razorpay_payment_id ?? null,
            amount: reservedPaise / 100,
            status: 'PENDING',
            idempotency_key: args.p_idempotency_key,
          });
        }
      }
      state.booking.status = 'CANCELLED';
      state.booking.booking_status = 'CANCELLED';
      return {
        data: [{ applied: true, reason: 'CANCELLED', outbox_id: outboxId, reserved_paise: reservedPaise }],
        error: null,
      };
    }
    return { data: null, error: { message: `unexpected rpc ${name}` } };
  });

  return { state, mockGetCurrentUser, mockFrom, mockRpc, mockRevalidatePath };
});

vi.mock('next/cache', () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: () => ({
    from: mockFrom,
    rpc: mockRpc,
  }),
}));

vi.mock('@/lib/auth', () => ({
  getCurrentUser: mockGetCurrentUser,
}));

import { adminCancelBookingAction } from '@/app/actions/admin';

const BOOKING_ID = '00000000-0000-4000-a000-000000000910';

describe('P0-07 & P0-08 Atomic admin cancellation and verified-capture refund reservation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.failOutboxInsert = false;
    state.refund_outbox = [];
    state.audit_logs = [];
    state.rpcCalls = [];
    state.booking = {
      id: BOOKING_ID,
      status: 'CONFIRMED',
      booking_status: 'CONFIRMED',
      total_amount: 15500,
      advance_amount: 7100,
      remaining_amount: 0,
      razorpay_payment_id: 'pay_full_15500',
      payment_status: 'PAID',
    };
    state.payments = [
      {
        booking_id: BOOKING_ID,
        razorpay_payment_id: 'pay_full_15500',
        amount: 15500,
        status: 'CAPTURED',
      },
    ];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('Case A (P0-08): reserves full verified capture 1,550,000 paise instead of stale advance 710,000 paise via atomic RPC', async () => {
    const res = await adminCancelBookingAction(BOOKING_ID, 'Customer full refund request', true);
    expect(res).toMatchObject({ success: true });
    expect(state.rpcCalls).toHaveLength(1);
    expect(state.rpcCalls[0].name).toBe('admin_cancel_booking_and_reserve_refund');
    expect(state.refund_outbox).toHaveLength(1);
    expect(state.refund_outbox[0].amount).toBe(15500);
    expect(state.booking?.status).toBe('CANCELLED');
  });

  it('Case B (P0-07): leaves booking uncancelled when outbox insert fails, and retry creates exactly one cancellation and obligation', async () => {
    state.failOutboxInsert = true;
    const failedRes = await adminCancelBookingAction(BOOKING_ID, 'Transient fault test', true);
    expect(failedRes.error).toBeTruthy();
    expect(state.booking?.status).toBe('CONFIRMED');
    expect(state.refund_outbox).toHaveLength(0);

    state.failOutboxInsert = false;
    const retryRes = await adminCancelBookingAction(BOOKING_ID, 'Transient fault test', true);
    expect(retryRes).toMatchObject({ success: true });
    expect(state.booking?.status).toBe('CANCELLED');
    expect(state.refund_outbox).toHaveLength(1);
    expect(state.refund_outbox[0].amount).toBe(15500);
  });
});
