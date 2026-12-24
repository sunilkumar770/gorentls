/** @vitest-environment node */
import crypto from 'crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { state, mockFrom, mockRpc } = vi.hoisted(() => {
  const state = {
    webhook_events: [] as Array<{ event_id: string; event_type: string; payload: any }>,
    refund_outbox: [] as Record<string, any>[],
    rpcCalls: [] as Array<{ name: string; args: Record<string, any> }>,
    rpcError: null as { message: string } | null,
    lookupError: null as { message: string } | null,
  };

  function makeSelect(table: string) {
    const filters: Array<(r: Record<string, any>) => boolean> = [];
    const exec = async () => {
      if (table === 'refund_outbox' && state.lookupError) {
        return { data: null, error: state.lookupError };
      }
      const rows = ((state as any)[table] as Record<string, any>[]).filter((r) =>
        filters.every((f) => f(r))
      );
      return { data: rows.map((r) => ({ ...r })), error: null };
    };
    const b: any = {
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return b;
      },
      maybeSingle: async () => {
        const res = await exec();
        if (res.error) return { data: null, error: res.error };
        return { data: res.data[0] ?? null, error: null };
      },
    };
    return b;
  }

  function makeUpdate(table: string, patch: Record<string, any>) {
    const filters: Array<(r: Record<string, any>) => boolean> = [];
    const exec = async () => {
      const matched = ((state as any)[table] as Record<string, any>[]).filter((r) =>
        filters.every((f) => f(r))
      );
      const updated: Record<string, any>[] = [];
      for (const row of matched) {
        Object.assign(row, patch);
        updated.push({ ...row });
      }
      return { data: updated, error: null };
    };
    const b: any = {
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return b;
      },
      select: async () => exec(),
      then: (res: any, rej: any) => exec().then(res, rej),
    };
    return b;
  }

  const mockFrom = vi.fn((table: string) => ({
    select: () => makeSelect(table),
    insert: async (row: any) => {
      if (table === 'webhook_events') {
        if (state.webhook_events.some((e) => e.event_id === row.event_id)) {
          return { error: { code: '23505', message: 'duplicate' } };
        }
        state.webhook_events.push(row);
      }
      return { error: null };
    },
    delete: () => ({
      eq: async (col: string, val: any) => {
        if (table === 'webhook_events') {
          state.webhook_events = state.webhook_events.filter((e: any) => e[col] !== val);
        }
        return { error: null };
      },
    }),
    update: (patch: Record<string, any>) => makeUpdate(table, patch),
  }));

  const mockRpc = vi.fn(async (name: string, args: Record<string, any>) => {
    state.rpcCalls.push({ name, args });
    if (state.rpcError) return { data: null, error: state.rpcError };
    if (name === 'finalize_refund_claim_and_split') {
      const row = state.refund_outbox.find((r) => r.id === args.p_outbox_id);
      if (!row || row.status !== 'PROCESSING' || row.claim_token !== args.p_claim_token) {
        return { data: [{ applied: false, reason: 'CLAIM_OWNERSHIP_LOST' }], error: null };
      }
      row.status = 'COMPLETED';
      row.claim_token = null;
      row.claim_expires_at = null;
      return { data: [{ applied: true, reason: 'COMPLETED' }], error: null };
    }
    return { data: null, error: null };
  });

  return { state, mockFrom, mockRpc };
});

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => ({
    from: mockFrom,
    rpc: mockRpc,
  }),
}));

vi.mock('@/lib/validateEnv', () => ({
  validateEnv: vi.fn(),
}));

import { POST } from '@/app/api/webhooks/razorpay/route';

const WEBHOOK_SECRET = 'test_webhook_secret_12345';

function makeSignedWebhook(eventId: string, bodyObj: Record<string, any>) {
  const rawBody = JSON.stringify(bodyObj);
  const sig = crypto.createHmac('sha256', WEBHOOK_SECRET).update(rawBody).digest('hex');
  return new Request('https://www.gorentls.com/api/webhooks/razorpay', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-razorpay-signature': sig,
      'x-razorpay-event-id': eventId,
    },
    body: rawBody,
  });
}

describe('P0-04 Razorpay refund webhook isolation & transactional finalization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', WEBHOOK_SECRET);
    state.webhook_events = [];
    state.rpcCalls = [];
    state.rpcError = null;
    state.lookupError = null;
    state.refund_outbox = [
      {
        id: 'ob-a',
        booking_id: 'bk-shared-1',
        payment_id: 'pay_shared_1',
        amount: 3000,
        status: 'PENDING',
        rp_refund_id: 'rfnd_A',
        claim_token: null,
        claim_expires_at: null,
      },
      {
        id: 'ob-b',
        booking_id: 'bk-shared-1',
        payment_id: 'pay_shared_1',
        amount: 4100,
        status: 'PENDING',
        rp_refund_id: 'rfnd_B',
        claim_token: null,
        claim_expires_at: null,
      },
    ];
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('finalizes only A via RPC on processed A twice, ignores out-of-order failed A, and leaves B untouched', async () => {
    const procA1 = await POST(
      makeSignedWebhook('evt_proc_a_1', {
        event: 'refund.processed',
        payload: {
          refund: {
            entity: {
              id: 'rfnd_A',
              payment_id: 'pay_shared_1',
              amount: 300000,
              currency: 'INR',
              notes: { booking_id: 'bk-shared-1' },
            },
          },
        },
      })
    );
    expect(procA1.status).toBe(200);
    expect(state.rpcCalls).toHaveLength(1);
    expect(state.rpcCalls[0].name).toBe('finalize_refund_claim_and_split');
    expect(state.rpcCalls[0].args.p_outbox_id).toBe('ob-a');
    expect(state.rpcCalls[0].args.p_rp_refund_id).toBe('rfnd_A');
    expect(state.refund_outbox[0].status).toBe('COMPLETED');
    expect(state.refund_outbox[1].status).toBe('PENDING');

    // Second distinct event ID delivering duplicate refund.processed for A -> idempotent no-op
    const procA2 = await POST(
      makeSignedWebhook('evt_proc_a_2', {
        event: 'refund.processed',
        payload: {
          refund: {
            entity: {
              id: 'rfnd_A',
              payment_id: 'pay_shared_1',
              amount: 300000,
              currency: 'INR',
              notes: { booking_id: 'bk-shared-1' },
            },
          },
        },
      })
    );
    expect(procA2.status).toBe(200);
    expect(state.rpcCalls).toHaveLength(1);
    expect(state.refund_outbox[0].status).toBe('COMPLETED');
    expect(state.refund_outbox[1].status).toBe('PENDING');

    // Out-of-order refund.failed for A -> MUST NOT revert A to PENDING or touch B
    const failA = await POST(
      makeSignedWebhook('evt_fail_a', {
        event: 'refund.failed',
        payload: {
          refund: {
            entity: {
              id: 'rfnd_A',
              payment_id: 'pay_shared_1',
              notes: { booking_id: 'bk-shared-1' },
              status_details: { reason: 'stale failure' },
            },
          },
        },
      })
    );
    expect(failA.status).toBe(200);
    expect(state.refund_outbox[0].status).toBe('COMPLETED');
    expect(state.refund_outbox[1].status).toBe('PENDING');
  });

  it('defers unbound refund.processed without mutating any row sharing booking/payment', async () => {
    const res = await POST(
      makeSignedWebhook('evt_unbound', {
        event: 'refund.processed',
        payload: {
          refund: {
            entity: {
              id: 'rfnd_unknown_99',
              payment_id: 'pay_shared_1',
              amount: 300000,
              currency: 'INR',
              notes: { booking_id: 'bk-shared-1' },
            },
          },
        },
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.reconciled).toBe(false);
    expect(body.reason).toBe('REFUND_OUTBOX_NOT_BOUND_YET');
    expect(state.rpcCalls).toHaveLength(0);
    expect(state.refund_outbox[0].status).toBe('PENDING');
    expect(state.refund_outbox[1].status).toBe('PENDING');
  });

  it('quarantines only PENDING B on refund.failed B and releases idempotency lock on RPC failure', async () => {
    const failB = await POST(
      makeSignedWebhook('evt_fail_b', {
        event: 'refund.failed',
        payload: {
          refund: {
            entity: {
              id: 'rfnd_B',
              payment_id: 'pay_shared_1',
              notes: { booking_id: 'bk-shared-1' },
              status_details: { reason: 'bank rejection' },
            },
          },
        },
      })
    );
    expect(failB.status).toBe(200);
    expect(state.refund_outbox[0].status).toBe('PENDING');
    expect(state.refund_outbox[1].status).toBe('FAILED');
    expect(state.refund_outbox[1].last_error).toContain('CRITICAL_MANUAL_REVIEW');

    // RPC failure on A MUST return 500 and delete webhook_events lock so Razorpay retries
    state.rpcError = { message: 'transient db timeout' };
    const rpcFail = await POST(
      makeSignedWebhook('evt_proc_a_err', {
        event: 'refund.processed',
        payload: {
          refund: {
            entity: {
              id: 'rfnd_A',
              payment_id: 'pay_shared_1',
              amount: 300000,
              currency: 'INR',
              notes: { booking_id: 'bk-shared-1' },
            },
          },
        },
      })
    );
    expect(rpcFail.status).toBe(500);
    expect(state.webhook_events.some((e) => e.event_id === 'evt_proc_a_err')).toBe(false);
  });
});
