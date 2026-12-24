/** @vitest-environment node */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const {
  state,
  mockRazorpayCtor,
  mockRazorpayRefund,
  mockRazorpayRefundFetch,
  mockRazorpayFetchMultipleRefund,
  mockGetRazorpayKeys,
  mockSupabaseFrom,
  mockSupabaseRpc,
  mockGetSupabaseAdminClient,
  mockFetch,
} = vi.hoisted(() => {
  const state = {
    refund_outbox: [] as Record<string, any>[],
    payouts: [] as Record<string, any>[],
    bookings: [] as Record<string, any>[],
    fetchErrorByTable: {} as Record<string, { message: string } | null>,
    updateErrorHook: null as null | ((table: string, row: Record<string, any>, patch: Record<string, any>, callIndex: number) => { message: string } | null),
    updateCallCounts: {} as Record<string, number>,
    onBeforeUpdate: null as null | ((table: string, row: Record<string, any>, patch: Record<string, any>) => Promise<void> | void),
    onAfterSelect: null as null | ((table: string, result: Record<string, any>[]) => void),
    rpcError: null as { message: string } | null,
    razorpayKeyCalls: 0,
    razorpayCtorCalls: 0,
    dbClientCalls: 0,
  };

  const mockRazorpayRefund = vi.fn();
  const mockRazorpayRefundFetch = vi.fn(async (id: string): Promise<any> => {
    const matched = state.refund_outbox.find((r) => r.rp_refund_id === id);
    return {
      id,
      status: 'processed',
      payment_id: matched?.payment_id ?? 'pay_test',
      currency: 'INR',
      amount: matched ? Math.round(Number(matched.amount) * 100) : 0,
    };
  });
  const mockRazorpayFetchMultipleRefund = vi.fn<(...args: [string, any?]) => Promise<{ items: any[] }>>(
    () => Promise.resolve({ items: [] })
  );
  const mockRazorpayCtor = vi.fn(function MockRazorpay(this: any) {
    state.razorpayCtorCalls += 1;
    this.payments = {
      refund: mockRazorpayRefund,
      fetchMultipleRefund: mockRazorpayFetchMultipleRefund,
    };
    this.refunds = { fetch: mockRazorpayRefundFetch };
  });

  const mockGetRazorpayKeys = vi.fn(() => {
    state.razorpayKeyCalls += 1;
    return {
      keyId: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || 'rzp_test_synthetic_worker',
      keySecret: process.env.RAZORPAY_KEY_SECRET || 'synthetic_test_secret',
    };
  });

  function applyFilters(rows: Record<string, any>[], filters: Array<(r: Record<string, any>) => boolean>) {
    return rows.filter((r) => filters.every((f) => f(r)));
  }

  function compareValues(a: any, b: any, ascending: boolean, nullsFirst: boolean) {
    const aNull = a === null || a === undefined;
    const bNull = b === null || b === undefined;
    if (aNull && bNull) return 0;
    if (aNull) return nullsFirst ? -1 : 1;
    if (bNull) return nullsFirst ? 1 : -1;
    if (a < b) return ascending ? -1 : 1;
    if (a > b) return ascending ? 1 : -1;
    return 0;
  }

  function evalSingleFilter(part: string, row: Record<string, any>): boolean {
    const dotIdx = part.indexOf('.');
    const rest = part.slice(dotIdx + 1);
    const col = part.slice(0, dotIdx);
    const dot2 = rest.indexOf('.');
    const op = rest.slice(0, dot2);
    const val = rest.slice(dot2 + 1);
    const rv = row[col];
    if (op === 'is' && val === 'null') return rv === null || rv === undefined;
    if (op === 'lte') return rv !== null && rv !== undefined && String(rv) <= val;
    if (op === 'lt') return rv !== null && rv !== undefined && String(rv) < val;
    if (op === 'eq') return String(rv) === val;
    return false;
  }

  function splitTopLevelOr(expr: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < expr.length; i++) {
      if (expr[i] === '(') depth++;
      else if (expr[i] === ')') depth--;
      else if (expr[i] === ',' && depth === 0) {
        parts.push(expr.slice(start, i).trim());
        start = i + 1;
      }
    }
    parts.push(expr.slice(start).trim());
    return parts.filter(Boolean);
  }

  function parseOrClause(expr: string): (r: Record<string, any>) => boolean {
    const parts = splitTopLevelOr(expr);
    return (row) =>
      parts.some((part) => {
        if (part.startsWith('and(') && part.endsWith(')')) {
          const inner = splitTopLevelOr(part.slice(4, -1));
          return inner.every((sub) => evalSingleFilter(sub, row));
        }
        return evalSingleFilter(part, row);
      });
  }

  function makeSelectBuilder(table: string) {
    const filters: Array<(r: Record<string, any>) => boolean> = [];
    const orders: Array<{ col: string; ascending: boolean; nullsFirst: boolean }> = [];
    let limitN: number | null = null;

    const execute = async () => {
      if (state.fetchErrorByTable[table]) {
        return { data: null, error: state.fetchErrorByTable[table] };
      }
      const rows = (state as any)[table] as Record<string, any>[];
      let result = applyFilters(rows, filters).map((r) => ({ ...r }));
      if (orders.length > 0) {
        result.sort((a, b) => {
          for (const o of orders) {
            const cmp = compareValues(a[o.col], b[o.col], o.ascending, o.nullsFirst);
            if (cmp !== 0) return cmp;
          }
          return 0;
        });
      }
      if (limitN !== null) {
        result = result.slice(0, limitN);
      }
      if (state.onAfterSelect) {
        state.onAfterSelect(table, result);
      }
      return { data: result, error: null };
    };

    const builder: any = {
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      neq(col: string, val: any) {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      in(col: string, vals: any[]) {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      lte(col: string, val: any) {
        filters.push((r) => r[col] !== null && r[col] !== undefined && String(r[col]) <= String(val));
        return builder;
      },
      lt(col: string, val: any) {
        filters.push((r) => r[col] !== null && r[col] !== undefined && String(r[col]) < String(val));
        return builder;
      },
      gte(col: string, val: any) {
        filters.push((r) => r[col] !== null && r[col] !== undefined && String(r[col]) >= String(val));
        return builder;
      },
      is(col: string, val: any) {
        filters.push((r) => (val === null ? r[col] === null || r[col] === undefined : r[col] === val));
        return builder;
      },
      or(expr: string) {
        filters.push(parseOrClause(expr));
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean; nullsFirst?: boolean }) {
        const ascending = opts?.ascending ?? true;
        orders.push({ col, ascending, nullsFirst: opts?.nullsFirst ?? (ascending ? false : true) });
        return builder;
      },
      limit(n: number) {
        limitN = n;
        return builder;
      },
      then(resolve: any, reject: any) {
        return execute().then(resolve, reject);
      },
    };
    return builder;
  }

  function makeUpdateBuilder(table: string, patch: Record<string, any>) {
    const filters: Array<(r: Record<string, any>) => boolean> = [];

    const execute = async () => {
      const rows = (state as any)[table] as Record<string, any>[];
      const matched = applyFilters(rows, filters);
      const updated: Record<string, any>[] = [];

      for (const row of matched) {
        const key = `${table}`;
        state.updateCallCounts[key] = (state.updateCallCounts[key] || 0) + 1;
        const callIndex = state.updateCallCounts[key];

        if (state.onBeforeUpdate) {
          await state.onBeforeUpdate(table, row, patch);
        }

        if (state.updateErrorHook) {
          const err = state.updateErrorHook(table, row, patch, callIndex);
          if (err) {
            return { data: null, error: err };
          }
        }

        Object.assign(row, patch);
        updated.push({ ...row });
      }
      return { data: updated, error: null };
    };

    const builder: any = {
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      is(col: string, val: any) {
        filters.push((r) => (val === null ? r[col] === null || r[col] === undefined : r[col] === val));
        return builder;
      },
      or(expr: string) {
        filters.push(parseOrClause(expr));
        return builder;
      },
      select() {
        return execute();
      },
      then(resolve: any, reject: any) {
        return execute().then(resolve, reject);
      },
    };
    return builder;
  }

  const mockSupabaseFrom = vi.fn((table: string) => ({
    select: () => makeSelectBuilder(table),
    update: (patch: Record<string, any>) => makeUpdateBuilder(table, patch),
  }));

  const mockSupabaseRpc = vi.fn(async (fnName?: string, args?: Record<string, any>): Promise<{ data?: any; error: any }> => {
    if (state.rpcError) return { data: null, error: state.rpcError };
    if (fnName === 'finalize_refund_claim_and_split' && args) {
      const row = state.refund_outbox.find((r) => r.id === args.p_outbox_id);
      if (!row) return { data: [{ applied: false, reason: 'OUTBOX_NOT_FOUND' }], error: null };
      if (state.onBeforeUpdate) {
        await state.onBeforeUpdate('refund_outbox', row, { status: 'COMPLETED' });
      }
      if (state.updateErrorHook) {
        const key = 'refund_outbox';
        state.updateCallCounts[key] = (state.updateCallCounts[key] || 0) + 1;
        const err = state.updateErrorHook('refund_outbox', row, { status: 'COMPLETED' }, state.updateCallCounts[key]);
        if (err) return { data: null, error: err };
      }
      if (row.status !== 'PROCESSING' || !row.claim_token || !args.p_claim_token || row.claim_token !== args.p_claim_token) {
        return { data: [{ applied: false, reason: 'CLAIM_OWNERSHIP_LOST' }], error: null };
      }
      if (!row.claim_expires_at || new Date(row.claim_expires_at).getTime() <= Date.now()) {
        return { data: [{ applied: false, reason: 'CLAIM_LEASE_EXPIRED' }], error: null };
      }
      if (!row.rp_refund_id || !args.p_rp_refund_id || row.rp_refund_id !== args.p_rp_refund_id) {
        return { data: [{ applied: false, reason: 'PROVIDER_REFUND_ID_MISMATCH' }], error: null };
      }
      if (Math.round(Number(row.amount) * 100) !== Math.round(Number(args.p_refund_amount) * 100)) {
        return { data: [{ applied: false, reason: 'AMOUNT_MISMATCH' }], error: null };
      }
      row.status = 'COMPLETED';
      row.rp_refund_id = args.p_rp_refund_id || row.rp_refund_id;
      row.claim_token = null;
      row.claim_expires_at = null;
      row.updated_at = new Date().toISOString();
      return { data: [{ applied: true, reason: 'COMPLETED' }], error: null };
    }
    return { data: null, error: null };
  });

  const mockGetSupabaseAdminClient = vi.fn(() => {
    state.dbClientCalls += 1;
    return { from: mockSupabaseFrom, rpc: mockSupabaseRpc };
  });

  const mockFetch = vi.fn();

  return {
    state,
    mockRazorpayCtor,
    mockRazorpayRefund,
    mockRazorpayRefundFetch,
    mockRazorpayFetchMultipleRefund,
    mockGetRazorpayKeys,
    mockSupabaseFrom,
    mockSupabaseRpc,
    mockGetSupabaseAdminClient,
    mockFetch,
  };
});

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: mockGetSupabaseAdminClient,
}));

vi.mock('@/lib/razorpay', () => ({
  getRazorpayKeys: mockGetRazorpayKeys,
}));

vi.mock('razorpay', () => ({
  default: mockRazorpayCtor,
}));

import { POST as refundRetryPOST } from '@/app/api/jobs/refund-retry/route';
import { POST as payoutEnginePOST } from '@/app/api/jobs/payout-engine/route';

const CRON_SECRET = 'test-contract-cron-secret-2026';
const BASE_NOW = new Date('2026-12-24T04:00:00.000Z');

function makeReq(path: string, secret: string | null = CRON_SECRET) {
  const headers: Record<string, string> = {};
  if (secret !== null) headers['authorization'] = `Bearer ${secret}`;
  return new Request(`http://localhost:3000${path}`, { method: 'POST', headers });
}

function resetState() {
  state.refund_outbox = [];
  state.payouts = [];
  state.bookings = [];
  state.fetchErrorByTable = {};
  state.updateErrorHook = null;
  state.updateCallCounts = {};
  state.onBeforeUpdate = null;
  state.onAfterSelect = null;
  state.rpcError = null;
  state.razorpayKeyCalls = 0;
  state.razorpayCtorCalls = 0;
  state.dbClientCalls = 0;
}

describe('Financial Workers Reliability Contract (P0-02, P0-03, P0-04)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRazorpayRefundFetch.mockImplementation(async (id: string) => {
      const matched = state.refund_outbox.find((r) => r.rp_refund_id === id);
      return {
        id,
        status: 'processed',
        payment_id: matched?.payment_id ?? 'pay_test',
        currency: 'INR',
        amount: matched ? Math.round(Number(matched.amount) * 100) : 0,
      };
    });
    mockRazorpayFetchMultipleRefund.mockImplementation(async () => ({ items: [] }));
    resetState();
    vi.useFakeTimers();
    vi.setSystemTime(BASE_NOW);
    vi.stubGlobal('fetch', mockFetch);
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('CRON_SECRET', CRON_SECRET);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-role-test-key');
    vi.stubEnv('ENABLE_REFUNDS', 'true');
    vi.stubEnv('ENABLE_PAYOUTS', 'true');
    vi.stubEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID', 'rzp_test_synthetic_worker');
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'synthetic_test_secret');
    vi.stubEnv('RAZORPAY_X_ACCOUNT_NUMBER', '2323230012345678');
    vi.stubEnv('RAZORPAY_LIVE_MODE', 'true');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Auth-first & feature-flag-before-provider-init
  // ───────────────────────────────────────────────────────────────────────────
  describe('Auth-first & Feature Flag Ordering', () => {
    it('refund-retry returns 401 before DB or provider init', async () => {
      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry', 'wrong'));
      expect(res.status).toBe(401);
      expect(state.dbClientCalls).toBe(0);
      expect(state.razorpayKeyCalls).toBe(0);
      expect(state.razorpayCtorCalls).toBe(0);
    });

    it('payout-engine returns 401 before DB or provider init', async () => {
      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine', null));
      expect(res.status).toBe(401);
      expect(state.dbClientCalls).toBe(0);
      expect(state.razorpayKeyCalls).toBe(0);
    });

    it('refund-retry checks ENABLE_REFUNDS before DB or provider init and returns outcome: disabled', async () => {
      vi.stubEnv('ENABLE_REFUNDS', 'false');
      delete process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.outcome).toBe('disabled');
      expect(json.message).toBe('Refund engine is disabled by feature flag');
      expect(state.dbClientCalls).toBe(0);
      expect(state.razorpayKeyCalls).toBe(0);
      expect(state.razorpayCtorCalls).toBe(0);
    });

    it('payout-engine checks ENABLE_PAYOUTS before validateRazorpayXConfig (even in production with test keys)', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('ENABLE_PAYOUTS', 'false');
      vi.stubEnv('RAZORPAY_LIVE_MODE', 'false');
      vi.stubEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID', 'rzp_test_12345678901234');
      vi.stubEnv('RAZORPAY_X_ACCOUNT_NUMBER', 'MOCK_ACC_NUM');

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.outcome).toBe('disabled');
      expect(json.message).toBe('Payout engine is disabled by feature flag');
      expect(state.dbClientCalls).toBe(0);
      expect(state.razorpayKeyCalls).toBe(0);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // refund-retry worker contract
  // ───────────────────────────────────────────────────────────────────────────
  describe('refund-retry worker contract', () => {
    it('empty queue returns 200 with outcome: no_work and zero counts without instantiating Razorpay', async () => {
      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toMatchObject({
        success: true,
        outcome: 'no_work',
        selected: 0,
        succeeded: 0,
        failed: 0,
        skipped: 0,
        reclaimed: 0,
        oldest_due_age_ms: null,
        time_budget_exceeded: false,
      });
      expect(state.razorpayCtorCalls).toBe(0);
    });

    it('processes exactly 10 oldest due refunds from 11 due (tie-broken by id ASC) and leaves 11th pending', async () => {
      // 11 rows: row-11 is newest; rows 01..02 share identical timestamp to verify id tie-break
      const rows = [
        { id: 'r-11', booking_id: 'b-11', payment_id: 'pay_11', amount: 100, status: 'PENDING', retry_count: 0, next_retry_at: '2026-12-24T03:59:00.000Z', rp_refund_id: null, created_at: '2026-12-24T03:00:00.000Z', updated_at: '2026-12-24T03:00:00.000Z' },
        { id: 'r-02', booking_id: 'b-02', payment_id: 'pay_02', amount: 100, status: 'PENDING', retry_count: 0, next_retry_at: '2026-12-24T03:00:00.000Z', rp_refund_id: null, created_at: '2026-12-24T02:00:00.000Z', updated_at: '2026-12-24T02:00:00.000Z' },
        { id: 'r-01', booking_id: 'b-01', payment_id: 'pay_01', amount: 100, status: 'PENDING', retry_count: 0, next_retry_at: '2026-12-24T03:00:00.000Z', rp_refund_id: null, created_at: '2026-12-24T02:00:00.000Z', updated_at: '2026-12-24T02:00:00.000Z' },
      ];
      for (let i = 3; i <= 10; i++) {
        const idx = String(i).padStart(2, '0');
        rows.push({
          id: `r-${idx}`,
          booking_id: `b-${idx}`,
          payment_id: `pay_${idx}`,
          amount: 100,
          status: 'PENDING',
          retry_count: 0,
          next_retry_at: `2026-12-24T03:${String(i).padStart(2, '0')}:00.000Z`,
          rp_refund_id: null,
          created_at: '2026-12-24T02:00:00.000Z',
          updated_at: '2026-12-24T02:00:00.000Z',
        });
      }
      state.refund_outbox = rows;

      const processedOrder: string[] = [];
      mockRazorpayRefund.mockImplementation(async (_payId: string, opts: any) => {
        processedOrder.push(opts.notes.outbox_id);
        return { id: `rfnd_${opts.notes.outbox_id}` };
      });

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toMatchObject({
        success: true,
        outcome: 'success',
        selected: 10,
        succeeded: 10,
        failed: 0,
        skipped: 0,
        reclaimed: 0,
        oldest_due_age_ms: 60 * 60 * 1000, // 03:00 -> 04:00
        time_budget_exceeded: false,
      });
      expect(processedOrder).toEqual(['r-01', 'r-02', 'r-03', 'r-04', 'r-05', 'r-06', 'r-07', 'r-08', 'r-09', 'r-10']);
      expect(state.refund_outbox.find((r) => r.id === 'r-11')?.status).toBe('PENDING');
    });

    it('includes PENDING refund rows with null next_retry_at (NULLS FIRST per schema default)', async () => {
      state.refund_outbox = [
        {
          id: 'r-null',
          booking_id: 'b-null',
          payment_id: 'pay_null',
          amount: 250,
          status: 'PENDING',
          retry_count: 0,
          next_retry_at: null,
          rp_refund_id: null,
          created_at: '2026-12-24T03:30:00.000Z',
          updated_at: '2026-12-24T03:30:00.000Z',
        },
        {
          id: 'r-future',
          booking_id: 'b-future',
          payment_id: 'pay_future',
          amount: 250,
          status: 'PENDING',
          retry_count: 1,
          next_retry_at: '2026-12-24T05:00:00.000Z',
          rp_refund_id: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockRazorpayRefund.mockResolvedValueOnce({ id: 'rfnd_null' });

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.selected).toBe(1);
      expect(json.succeeded).toBe(1);
      expect(state.refund_outbox.find((r) => r.id === 'r-null')?.status).toBe('COMPLETED');
      expect(state.refund_outbox.find((r) => r.id === 'r-future')?.status).toBe('PENDING');
    });

    it('counts failed COMPLETED persistence update as failure (NOT swallowed) and returns partial_failure 207 / failure 500', async () => {
      state.refund_outbox = [
        {
          id: 'r-ok',
          booking_id: 'b-ok',
          payment_id: 'pay_ok',
          amount: 100,
          status: 'PENDING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: 'rfnd_ok',
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
        {
          id: 'r-fail-complete',
          booking_id: 'b-fc',
          payment_id: 'pay_fc',
          amount: 100,
          status: 'PENDING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:05:00.000Z',
          rp_refund_id: 'rfnd_fc',
          created_at: '2026-12-24T03:05:00.000Z',
          updated_at: '2026-12-24T03:05:00.000Z',
        },
      ];

      state.updateErrorHook = (table, row, patch) => {
        if (table === 'refund_outbox' && row.id === 'r-fail-complete' && patch.status === 'COMPLETED') {
          return { message: 'connection reset during COMPLETED update' };
        }
        return null;
      };

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(207);
      const json = await res.json();
      expect(json).toMatchObject({
        success: false,
        outcome: 'partial_failure',
        selected: 2,
        succeeded: 1,
        failed: 1,
      });
      // Because finalize_refund_claim_and_split is atomic, a failure rolls back both ledger and COMPLETED write, safely releasing to PENDING with rp_refund_id preserved
      const failedRow = state.refund_outbox.find((r) => r.id === 'r-fail-complete');
      expect(failedRow?.status).toBe('PENDING');
      expect(failedRow?.rp_refund_id).toBe('rfnd_fc');
      expect(failedRow?.claim_token).toBeNull();
    });

    it('two concurrent workers CAS-claim so provider refund is called exactly once', async () => {
      state.refund_outbox = [
        {
          id: 'r-race',
          booking_id: 'b-race',
          payment_id: 'pay_race',
          amount: 500,
          status: 'PENDING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:50:00.000Z',
          rp_refund_id: null,
          created_at: '2026-12-24T03:50:00.000Z',
          updated_at: '2026-12-24T03:50:00.000Z',
        },
      ];
      mockRazorpayRefund.mockResolvedValue({ id: 'rfnd_race_once' });

      const [res1, res2] = await Promise.all([
        refundRetryPOST(makeReq('/api/jobs/refund-retry')),
        refundRetryPOST(makeReq('/api/jobs/refund-retry')),
      ]);

      expect(res1.status).toBe(200);
      expect(res2.status).toBe(200);
      expect(mockRazorpayRefund).toHaveBeenCalledTimes(1);
      expect(mockSupabaseRpc).toHaveBeenCalledTimes(1);
    });

    it('reconciles stale PROCESSING refund with rp_refund_id without re-calling Razorpay', async () => {
      state.refund_outbox = [
        {
          id: 'r-stale-with-id',
          booking_id: 'b-stale-1',
          payment_id: 'pay_s1',
          amount: 300,
          status: 'PROCESSING',
          retry_count: 1,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: 'rfnd_already_persisted',
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:45:00.000Z', // 15 min stale
        },
      ];

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toMatchObject({
        success: true,
        outcome: 'success',
        selected: 1,
        succeeded: 1,
        failed: 0,
        reclaimed: 1,
      });
      expect(mockRazorpayRefund).not.toHaveBeenCalled();
      expect(mockSupabaseRpc).toHaveBeenCalledWith(
        'finalize_refund_claim_and_split',
        expect.objectContaining({ p_rp_refund_id: 'rfnd_already_persisted' })
      );
      expect(state.refund_outbox[0].status).toBe('COMPLETED');
    });

    it('quarantines stale PROCESSING refund WITHOUT rp_refund_id to FAILED/CRITICAL_MANUAL_REVIEW (never double-refunds)', async () => {
      state.refund_outbox = [
        {
          id: 'r-stale-no-id',
          booking_id: 'b-stale-2',
          payment_id: 'pay_s2',
          amount: 300,
          status: 'PROCESSING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:45:00.000Z', // 15 min stale
        },
      ];

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json).toMatchObject({
        success: false,
        outcome: 'failure',
        selected: 1,
        succeeded: 0,
        failed: 1,
        reclaimed: 1,
      });
      expect(mockRazorpayRefund).not.toHaveBeenCalled();
      expect(state.refund_outbox[0].status).toBe('FAILED');
      expect(state.refund_outbox[0].next_retry_at).toBeNull();
      expect(state.refund_outbox[0].last_error).toMatch(/CRITICAL_MANUAL_REVIEW/i);
    });

    it('halts immediately in FAILED with CRITICAL_MANUAL_REVIEW if rp_refund_id persistence fails after Razorpay succeeds', async () => {
      state.refund_outbox = [
        {
          id: 'r-persist-fail',
          booking_id: 'b-pf',
          payment_id: 'pay_pf',
          amount: 750,
          status: 'PENDING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:55:00.000Z',
          rp_refund_id: null,
          created_at: '2026-12-24T03:55:00.000Z',
          updated_at: '2026-12-24T03:55:00.000Z',
        },
      ];
      mockRazorpayRefund.mockResolvedValueOnce({ id: 'rfnd_created_unpersisted' });
      state.updateErrorHook = (table, row, patch) => {
        if (table === 'refund_outbox' && row.id === 'r-persist-fail' && 'rp_refund_id' in patch) {
          return { message: 'db write timeout persisting rp_refund_id' };
        }
        return null;
      };

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json).toMatchObject({
        success: false,
        outcome: 'failure',
        selected: 1,
        succeeded: 0,
        failed: 1,
      });
      expect(state.refund_outbox[0].status).toBe('FAILED');
      expect(state.refund_outbox[0].next_retry_at).toBeNull();
      expect(state.refund_outbox[0].last_error).toMatch(/CRITICAL_MANUAL_REVIEW/i);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // payout-engine worker contract
  // ───────────────────────────────────────────────────────────────────────────
  describe('payout-engine worker contract', () => {
    it('empty queue returns 200 with outcome: no_work and zero counts', async () => {
      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toMatchObject({
        success: true,
        outcome: 'no_work',
        selected: 0,
        succeeded: 0,
        failed: 0,
        skipped: 0,
        reclaimed: 0,
        oldest_due_age_ms: null,
        time_budget_exceeded: false,
      });
    });

    it('excludes future payout (next_retry_at in future) and processes null/past payouts in deterministic order', async () => {
      state.payouts = [
        {
          id: 'p-future',
          booking_id: 'bk-future-1',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 1,
          scheduled_at: '2026-12-24T01:00:00.000Z',
          next_retry_at: '2026-12-24T06:00:00.000Z', // future!
          created_at: '2026-12-24T01:00:00.000Z',
          updated_at: '2026-12-24T01:00:00.000Z',
        },
        {
          id: 'p-b-tie',
          booking_id: 'bk-b-tie-1',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          scheduled_at: '2026-12-24T02:00:00.000Z',
          next_retry_at: '2026-12-24T03:00:00.000Z',
          created_at: '2026-12-24T02:00:00.000Z',
          updated_at: '2026-12-24T02:00:00.000Z',
        },
        {
          id: 'p-a-tie',
          booking_id: 'bk-a-tie-1',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          scheduled_at: '2026-12-24T02:00:00.000Z',
          next_retry_at: '2026-12-24T03:00:00.000Z',
          created_at: '2026-12-24T02:00:00.000Z',
          updated_at: '2026-12-24T02:00:00.000Z',
        },
        {
          id: 'p-null-due',
          booking_id: 'bk-null-01',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          scheduled_at: '2026-12-24T03:30:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:30:00.000Z',
          updated_at: '2026-12-24T03:30:00.000Z',
        },
      ];

      const calledIds: string[] = [];
      mockFetch.mockImplementation(async (_url: string, init: any) => {
        const body = JSON.parse(init.body);
        calledIds.push(body.reference_id);
        return new Response(JSON.stringify({ id: `pout_${body.reference_id}`, status: 'processed' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toMatchObject({
        success: true,
        outcome: 'success',
        selected: 3,
        succeeded: 3,
        failed: 0,
        skipped: 0,
      });
      // Null deadline first (initial payout), then equal timestamps tie-broken by id ASC
      expect(calledIds).toEqual(['p-null-due', 'p-a-tie', 'p-b-tie']);
      expect(state.payouts.find((p) => p.id === 'p-future')?.status).toBe('PENDING');
      // NEVER equate provider HTTP 200 / status: 'processed' with final settlement (must stay INITIATED)
      expect(state.payouts.find((p) => p.id === 'p-a-tie')?.status).toBe('INITIATED');
    });

    it('uses valid payout_status enum ON_HOLD (not invalid CONFIG_ERROR) when RAZORPAY_X_ACCOUNT_NUMBER is mock', async () => {
      vi.stubEnv('RAZORPAY_X_ACCOUNT_NUMBER', 'MOCK_ACC_NUM');
      state.payouts = [
        {
          id: 'p-cfg',
          booking_id: 'bk-cfg-001',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.outcome).toBe('failure');
      expect(state.payouts[0].status).toBe('ON_HOLD');
      expect(state.payouts[0].failure_reason).toMatch(/CONFIG_ERROR/i);
    });

    it('bounds payout batch size to 10 when 11 are due', async () => {
      state.payouts = Array.from({ length: 11 }, (_, i) => {
        const idx = String(i + 1).padStart(2, '0');
        return {
          id: `p-${idx}`,
          booking_id: `bk-${idx}-000`,
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          scheduled_at: `2026-12-24T03:${idx}:00.000Z`,
          next_retry_at: `2026-12-24T03:${idx}:00.000Z`,
          created_at: `2026-12-24T03:${idx}:00.000Z`,
          updated_at: `2026-12-24T03:${idx}:00.000Z`,
        };
      });

      mockFetch.mockImplementation(async (_url: string, init: any) => {
        const body = JSON.parse(init.body);
        return new Response(JSON.stringify({ id: `pout_${body.reference_id}` }), { status: 200 });
      });

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.selected).toBe(10);
      expect(json.succeeded).toBe(10);
      expect(state.payouts.find((p) => p.id === 'p-11')?.status).toBe('PENDING');
    });

    it('two concurrent payout workers CAS-claim so RazorpayX POST is called exactly once', async () => {
      state.payouts = [
        {
          id: 'p-race',
          booking_id: 'bk-race-01',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1500,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockFetch.mockResolvedValue(
        new Response(JSON.stringify({ id: 'pout_race_once' }), { status: 200 })
      );

      const [res1, res2] = await Promise.all([
        payoutEnginePOST(makeReq('/api/jobs/payout-engine')),
        payoutEnginePOST(makeReq('/api/jobs/payout-engine')),
      ]);

      expect(res1.status).toBe(200);
      expect(res2.status).toBe(200);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('reconciles stale PROCESSING payout WITH rp_payout_id to INITIATED without calling RazorpayX', async () => {
      state.payouts = [
        {
          id: 'p-stale-id',
          booking_id: 'bk-stale-1',
          owner_id: 'o-1',
          status: 'PROCESSING',
          net_amount: 1500,
          fund_account_id: 'fa_123',
          rp_payout_id: 'pout_already_created',
          retry_count: 0,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:40:00.000Z', // 20 min stale
        },
      ];

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toMatchObject({
        success: true,
        outcome: 'success',
        selected: 1,
        succeeded: 1,
        failed: 0,
        reclaimed: 1,
      });
      expect(mockFetch).not.toHaveBeenCalled();
      expect(state.payouts[0].status).toBe('INITIATED');
    });

    it('quarantines stale PROCESSING payout WITHOUT rp_payout_id to ON_HOLD/MANUAL_REVIEW (never risks double transfer)', async () => {
      state.payouts = [
        {
          id: 'p-stale-noid',
          booking_id: 'bk-stale-2',
          owner_id: 'o-1',
          status: 'PROCESSING',
          net_amount: 1500,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:40:00.000Z', // 20 min stale
        },
      ];

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json).toMatchObject({
        success: false,
        outcome: 'failure',
        selected: 1,
        succeeded: 0,
        failed: 1,
        reclaimed: 1,
      });
      expect(mockFetch).not.toHaveBeenCalled();
      expect(state.payouts[0].status).toBe('ON_HOLD');
      expect(state.payouts[0].failure_reason).toMatch(/MANUAL_REVIEW/i);
    });

    it('does NOT reset payout to PENDING or claim success when INITIATED persistence fails after RazorpayX 200', async () => {
      state.payouts = [
        {
          id: 'p-persist-fail',
          booking_id: 'bk-pf-0001',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 2000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockFetch.mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'pout_unpersisted_123' }), { status: 200 })
      );
      state.updateErrorHook = (table, row, patch) => {
        if (table === 'payouts' && row.id === 'p-persist-fail' && patch.status === 'INITIATED') {
          return { message: 'db write failure on INITIATED update' };
        }
        return null;
      };

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json).toMatchObject({
        success: false,
        outcome: 'failure',
        selected: 1,
        succeeded: 0,
        failed: 1,
      });
      // Must NOT revert to PENDING!
      expect(state.payouts[0].status).toBe('ON_HOLD');
      expect(state.payouts[0].failure_reason).toMatch(/CRITICAL_MANUAL_REVIEW/i);
    });

    it('treats RazorpayX HTTP 200 without payout id as failure (never equates HTTP 200 with initiation/settlement)', async () => {
      state.payouts = [
        {
          id: 'p-no-id',
          booking_id: 'bk-no-id-1',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockFetch.mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }));

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.outcome).toBe('failure');
      expect(json.failed).toBe(1);
      expect(state.payouts[0].status).toBe('ON_HOLD');
      expect(state.payouts[0].failure_reason).toMatch(/MANUAL_REVIEW/i);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Review-requested regression guards
  // ───────────────────────────────────────────────────────────────────────────
  describe('Review Follow-up Regressions', () => {
    it('[1] refund-retry rechecks next_retry_at on CAS claim (skips row rescheduled into future after SELECT)', async () => {
      state.refund_outbox = [
        {
          id: 'r-resched',
          booking_id: 'b-resched',
          payment_id: 'pay_resched',
          amount: 100,
          status: 'PENDING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      state.onAfterSelect = (table, result) => {
        if (table === 'refund_outbox' && result.some((r) => r.id === 'r-resched')) {
          state.refund_outbox[0].next_retry_at = '2026-12-24T05:00:00.000Z';
        }
      };

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.skipped).toBe(1);
      expect(json.succeeded).toBe(0);
      expect(mockRazorpayRefund).not.toHaveBeenCalled();
      expect(state.refund_outbox[0].status).toBe('PENDING');
    });

    it('[1] payout-engine rechecks next_retry_at on CAS claim (skips row rescheduled into future after SELECT)', async () => {
      state.payouts = [
        {
          id: 'p-resched',
          booking_id: 'bk-resched-1',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: '2026-12-24T03:00:00.000Z',
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      state.onAfterSelect = (table, result) => {
        if (table === 'payouts' && result.some((r) => r.id === 'p-resched')) {
          state.payouts[0].next_retry_at = '2026-12-24T06:00:00.000Z';
        }
      };

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.skipped).toBe(1);
      expect(json.succeeded).toBe(0);
      expect(mockFetch).not.toHaveBeenCalled();
      expect(state.payouts[0].status).toBe('PENDING');
    });

    it('[2] payout-engine passes bounded AbortSignal.timeout to RazorpayX fetch', async () => {
      state.payouts = [
        {
          id: 'p-signal',
          booking_id: 'bk-signal-1',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];

      const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
      let receivedSignal: AbortSignal | undefined;
      mockFetch.mockImplementationOnce(async (_url: string, init: any) => {
        receivedSignal = init?.signal;
        return new Response(JSON.stringify({ id: 'pout_signal_1' }), { status: 200 });
      });

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(200);
      expect(receivedSignal).toBeInstanceOf(AbortSignal);
      expect(timeoutSpy).toHaveBeenCalledTimes(1);
      const timeoutMs = timeoutSpy.mock.calls[0][0];
      expect(timeoutMs).toBeGreaterThanOrEqual(1_000);
      expect(timeoutMs).toBeLessThanOrEqual(15_000);
      timeoutSpy.mockRestore();
    });

    it('[3] refund-retry guards post-claim updates with status=PROCESSING (does not overwrite concurrent external status)', async () => {
      state.refund_outbox = [
        {
          id: 'r-ext-mod',
          booking_id: 'b-ext',
          payment_id: 'pay_ext',
          amount: 400,
          status: 'PENDING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: 'rfnd_ext_1',
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockSupabaseRpc.mockImplementationOnce(async () => {
        // Simulate concurrent admin/webhook transitioning row out of PROCESSING
        state.refund_outbox[0].status = 'FAILED';
        return { error: null };
      });

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.skipped).toBe(1);
      expect(json.succeeded).toBe(0);
      expect(state.refund_outbox[0].status).toBe('FAILED');
    });

    it('[3] payout-engine guards post-claim updates with status=PROCESSING (does not overwrite concurrent webhook SUCCESS/ON_HOLD)', async () => {
      state.payouts = [
        {
          id: 'p-ext-mod',
          booking_id: 'bk-ext-01',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockFetch.mockImplementationOnce(async () => {
        // Simulate webhook marking payout SUCCESS before INITIATED write executes
        state.payouts[0].status = 'SUCCESS';
        return new Response(JSON.stringify({ id: 'pout_ext_1' }), { status: 200 });
      });

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.skipped).toBe(1);
      expect(json.succeeded).toBe(0);
      expect(state.payouts[0].status).toBe('SUCCESS');
    });

    it('[4] refund-retry trims refundRes.id so whitespace-only id triggers CRITICAL_MANUAL_REVIEW guard', async () => {
      state.refund_outbox = [
        {
          id: 'r-ws-id',
          booking_id: 'b-ws',
          payment_id: 'pay_ws',
          amount: 200,
          status: 'PENDING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockRazorpayRefund.mockResolvedValueOnce({ id: '   ' });

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.outcome).toBe('failure');
      expect(json.failed).toBe(1);
      expect(json.succeeded).toBe(0);
      expect(state.refund_outbox[0].status).toBe('FAILED');
      expect(state.refund_outbox[0].next_retry_at).toBeNull();
      expect(state.refund_outbox[0].last_error).toMatch(/CRITICAL_MANUAL_REVIEW/i);
      expect(state.refund_outbox[0].rp_refund_id).toBeNull();
    });

    it('[5] refund-retry reclaims stale PROCESSING row with NULL updated_at (quarantines when no rp_refund_id, resumes when set)', async () => {
      state.refund_outbox = [
        {
          id: 'r-null-upd-noid',
          booking_id: 'b-nu-1',
          payment_id: 'pay_nu1',
          amount: 100,
          status: 'PROCESSING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: null,
        },
        {
          id: 'r-null-upd-withid',
          booking_id: 'b-nu-2',
          payment_id: 'pay_nu2',
          amount: 100,
          status: 'PROCESSING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: 'rfnd_null_upd',
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: null,
        },
      ];

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(207);
      const json = await res.json();
      expect(json.reclaimed).toBe(2);
      expect(json.succeeded).toBe(1);
      expect(json.failed).toBe(1);
      expect(mockRazorpayRefund).not.toHaveBeenCalled();
      expect(state.refund_outbox.find((r) => r.id === 'r-null-upd-noid')?.status).toBe('FAILED');
      expect(state.refund_outbox.find((r) => r.id === 'r-null-upd-withid')?.status).toBe('COMPLETED');
    });

    it('[5] payout-engine reclaims stale PROCESSING row with NULL updated_at (quarantines to ON_HOLD when no rp_payout_id)', async () => {
      state.payouts = [
        {
          id: 'p-null-upd-noid',
          booking_id: 'bk-nu-01',
          owner_id: 'o-1',
          status: 'PROCESSING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: null,
        },
      ];

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.reclaimed).toBe(1);
      expect(json.failed).toBe(1);
      expect(mockFetch).not.toHaveBeenCalled();
      expect(state.payouts[0].status).toBe('ON_HOLD');
      expect(state.payouts[0].failure_reason).toMatch(/MANUAL_REVIEW/i);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Claim-token lease fencing (Sprint 1C)
  // ───────────────────────────────────────────────────────────────────────────
  describe('Claim-Token Lease Fencing (Sprint 1C)', () => {
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const TOKEN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const OLD_TOKEN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

    it('refund-retry: stale owner loses rp_refund_id persist when Worker B reclaims (0 rows, skipped, no RPC)', async () => {
      state.refund_outbox = [
        {
          id: 'r-fence-persist',
          booking_id: 'b-fp',
          payment_id: 'pay_fp',
          amount: 500,
          status: 'PENDING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: null,
          claim_token: null,
          claim_expires_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];

      let tokenA: string | null = null;
      let expiresA: string | null = null;
      let seenReceipt: string | null = null;
      mockRazorpayRefund.mockImplementationOnce(async (_payId: string, opts: any) => {
        seenReceipt = opts.receipt;
        tokenA = state.refund_outbox[0].claim_token;
        expiresA = state.refund_outbox[0].claim_expires_at;
        // Worker B reclaims lease while Worker A is paused on provider call
        state.refund_outbox[0].claim_token = TOKEN_B;
        state.refund_outbox[0].status = 'PROCESSING';
        return { id: 'rfnd_worker_a' };
      });

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(seenReceipt).toBe('refund_r-fence-persist');
      expect(tokenA).toMatch(UUID_RE);
      expect(expiresA).toBeTruthy();
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json).toMatchObject({ skipped: 0, succeeded: 0, failed: 1 });
      expect(mockSupabaseRpc).not.toHaveBeenCalled();
      expect(state.refund_outbox[0].status).toBe('PROCESSING');
      expect(state.refund_outbox[0].claim_token).toBe(TOKEN_B);
      expect(state.refund_outbox[0].rp_refund_id).toBeNull();
    });

    it('refund-retry: stale owner loses COMPLETED write when Worker B reclaims (0 rows, skipped)', async () => {
      state.refund_outbox = [
        {
          id: 'r-fence-complete',
          booking_id: 'b-fc',
          payment_id: 'pay_fc',
          amount: 500,
          status: 'PENDING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: 'rfnd_existing',
          claim_token: null,
          claim_expires_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];

      let tokenDuringRpc: string | null = null;
      mockSupabaseRpc.mockImplementationOnce(async () => {
        tokenDuringRpc = state.refund_outbox[0].claim_token;
        state.refund_outbox[0].claim_token = TOKEN_B;
        state.refund_outbox[0].status = 'PROCESSING';
        return { error: null };
      });

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(tokenDuringRpc).toMatch(UUID_RE);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toMatchObject({ skipped: 1, succeeded: 0, failed: 0 });
      expect(state.refund_outbox[0].status).toBe('PROCESSING');
      expect(state.refund_outbox[0].claim_token).toBe(TOKEN_B);
    });

    it('refund-retry: stale owner loses retry/PENDING write when Worker B reclaims (0 rows, skipped)', async () => {
      state.refund_outbox = [
        {
          id: 'r-fence-retry',
          booking_id: 'b-fr',
          payment_id: 'pay_fr',
          amount: 500,
          status: 'PENDING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: null,
          claim_token: null,
          claim_expires_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];

      mockRazorpayRefund.mockImplementationOnce(async () => {
        state.refund_outbox[0].claim_token = TOKEN_B;
        state.refund_outbox[0].status = 'PROCESSING';
        throw new Error('transient gateway timeout');
      });

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toMatchObject({ skipped: 1, succeeded: 0, failed: 0 });
      expect(state.refund_outbox[0].status).toBe('PROCESSING');
      expect(state.refund_outbox[0].claim_token).toBe(TOKEN_B);
      expect(state.refund_outbox[0].retry_count).toBe(0);
    });

    it('refund-retry: stale owner loses FAILED write when Worker B reclaims (0 rows, skipped)', async () => {
      state.refund_outbox = [
        {
          id: 'r-fence-failed',
          booking_id: 'b-ff',
          payment_id: 'pay_ff',
          amount: 500,
          status: 'PENDING',
          retry_count: 5,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: null,
          claim_token: null,
          claim_expires_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];

      mockRazorpayRefund.mockImplementationOnce(async () => {
        state.refund_outbox[0].claim_token = TOKEN_B;
        state.refund_outbox[0].status = 'PROCESSING';
        return { id: '   ' }; // CRITICAL_MANUAL_REVIEW -> FAILED
      });

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toMatchObject({ skipped: 1, succeeded: 0, failed: 0 });
      expect(state.refund_outbox[0].status).toBe('PROCESSING');
      expect(state.refund_outbox[0].claim_token).toBe(TOKEN_B);
      expect(state.refund_outbox[0].retry_count).toBe(5);
    });

    it('refund-retry: stale reclaim checks old claim_token, assigns fresh UUID, and clears claim fields on terminal/released states', async () => {
      state.refund_outbox = [
        {
          id: 'r-reclaim-cas-miss',
          booking_id: 'b-rcm',
          payment_id: 'pay_rcm',
          amount: 100,
          status: 'PROCESSING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: 'rfnd_rcm',
          claim_token: OLD_TOKEN,
          claim_expires_at: '2026-12-24T03:50:00.000Z',
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:40:00.000Z',
        },
        {
          id: 'r-reclaim-null-ok',
          booking_id: 'b-rno',
          payment_id: 'pay_rno',
          amount: 100,
          status: 'PROCESSING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: 'rfnd_rno',
          claim_token: null,
          claim_expires_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:45:00.000Z',
        },
        {
          id: 'r-reclaim-quarantine',
          booking_id: 'b-rq',
          payment_id: 'pay_rq',
          amount: 100,
          status: 'PROCESSING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: null,
          claim_token: OLD_TOKEN,
          claim_expires_at: '2026-12-24T03:48:00.000Z',
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:46:00.000Z',
        },
      ];

      state.onAfterSelect = (table, result) => {
        if (table === 'refund_outbox' && result.some((r) => r.id === 'r-reclaim-cas-miss')) {
          // Concurrent reclaim changed claim_token without changing updated_at
          state.refund_outbox[0].claim_token = TOKEN_B;
        }
      };

      let tokenDuringRpc: string | null = null;
      let expiresDuringRpc: string | null = null;
      mockSupabaseRpc.mockImplementationOnce(async () => {
        const row = state.refund_outbox.find((r) => r.id === 'r-reclaim-null-ok')!;
        tokenDuringRpc = row.claim_token;
        expiresDuringRpc = row.claim_expires_at;
        row.status = 'COMPLETED';
        row.claim_token = null;
        row.claim_expires_at = null;
        return { data: [{ applied: true, reason: 'COMPLETED' }], error: null };
      });

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(207);
      const json = await res.json();
      expect(json).toMatchObject({ skipped: 1, reclaimed: 2, succeeded: 1, failed: 1 });
      expect(tokenDuringRpc).toMatch(UUID_RE);
      expect(tokenDuringRpc).not.toBe(OLD_TOKEN);
      expect(expiresDuringRpc).toBeTruthy();

      // Lost CAS reclaim row untouched
      expect(state.refund_outbox[0].claim_token).toBe(TOKEN_B);
      expect(state.refund_outbox[0].status).toBe('PROCESSING');
      // COMPLETED clears claim fields
      expect(state.refund_outbox[1].status).toBe('COMPLETED');
      expect(state.refund_outbox[1].claim_token).toBeNull();
      expect(state.refund_outbox[1].claim_expires_at).toBeNull();
      // FAILED quarantine clears claim fields
      expect(state.refund_outbox[2].status).toBe('FAILED');
      expect(state.refund_outbox[2].claim_token).toBeNull();
      expect(state.refund_outbox[2].claim_expires_at).toBeNull();
    });

    it('refund-retry: clears claim_token and claim_expires_at on PENDING retry release', async () => {
      state.refund_outbox = [
        {
          id: 'r-clear-retry',
          booking_id: 'b-cr',
          payment_id: 'pay_cr',
          amount: 100,
          status: 'PENDING',
          retry_count: 0,
          next_retry_at: '2026-12-24T03:00:00.000Z',
          rp_refund_id: null,
          claim_token: null,
          claim_expires_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      let tokenDuringRefund: string | null = null;
      let expiresDuringRefund: string | null = null;
      mockRazorpayRefund.mockImplementationOnce(async () => {
        tokenDuringRefund = state.refund_outbox[0].claim_token;
        expiresDuringRefund = state.refund_outbox[0].claim_expires_at;
        throw new Error('temporary network failure');
      });

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(tokenDuringRefund).toMatch(UUID_RE);
      expect(expiresDuringRefund).toBeTruthy();
      expect(res.status).toBe(500);
      expect(state.refund_outbox[0].status).toBe('PENDING');
      expect(state.refund_outbox[0].claim_token).toBeNull();
      expect(state.refund_outbox[0].claim_expires_at).toBeNull();
    });

    it('payout-engine: stale owner loses INITIATED write when Worker B reclaims (0 rows, skipped)', async () => {
      state.payouts = [
        {
          id: 'p-fence-init',
          booking_id: 'bk-fi-01',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];

      let seenIdempotencyKey: string | null = null;
      let tokenDuringFetch: string | null = null;
      let expiresDuringFetch: string | null = null;
      mockFetch.mockImplementationOnce(async (_url: string, init: any) => {
        seenIdempotencyKey = init.headers['X-Payout-Idempotency'];
        tokenDuringFetch = state.payouts[0].claim_token;
        expiresDuringFetch = state.payouts[0].claim_expires_at;
        state.payouts[0].claim_token = TOKEN_B;
        state.payouts[0].status = 'PROCESSING';
        return new Response(JSON.stringify({ id: 'pout_worker_a' }), { status: 200 });
      });

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(seenIdempotencyKey).toBe('p-fence-init');
      expect(tokenDuringFetch).toMatch(UUID_RE);
      expect(expiresDuringFetch).toBeTruthy();
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toMatchObject({ skipped: 1, succeeded: 0, failed: 0 });
      expect(state.payouts[0].status).toBe('PROCESSING');
      expect(state.payouts[0].claim_token).toBe(TOKEN_B);
      expect(state.payouts[0].rp_payout_id).toBeNull();
    });

    it('payout-engine: stale owner loses empty-200 ON_HOLD write when Worker B reclaims (0 rows, skipped)', async () => {
      state.payouts = [
        {
          id: 'p-fence-empty200',
          booking_id: 'bk-fe-01',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];

      mockFetch.mockImplementationOnce(async () => {
        state.payouts[0].claim_token = TOKEN_B;
        state.payouts[0].status = 'PROCESSING';
        return new Response(JSON.stringify({}), { status: 200 });
      });

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toMatchObject({ skipped: 1, succeeded: 0, failed: 0 });
      expect(state.payouts[0].status).toBe('PROCESSING');
      expect(state.payouts[0].claim_token).toBe(TOKEN_B);
    });

    it('payout-engine: stale owner loses initiateErr ON_HOLD write when Worker B reclaims (0 rows, skipped)', async () => {
      state.payouts = [
        {
          id: 'p-fence-initerr',
          booking_id: 'bk-fie-01',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];

      mockFetch.mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'pout_initerr' }), { status: 200 })
      );
      state.updateErrorHook = (table, row, patch) => {
        if (table === 'payouts' && row.id === 'p-fence-initerr' && patch.status === 'INITIATED') {
          // Simulate Worker B reclaiming before fallback ON_HOLD write
          row.claim_token = TOKEN_B;
          row.status = 'PROCESSING';
          return { message: 'db error on INITIATED' };
        }
        return null;
      };

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toMatchObject({ skipped: 1, succeeded: 0, failed: 0 });
      expect(state.payouts[0].status).toBe('PROCESSING');
      expect(state.payouts[0].claim_token).toBe(TOKEN_B);
    });

    it('payout-engine: stale owner loses retry/PENDING and FAILED writes when Worker B reclaims (0 rows, skipped)', async () => {
      state.payouts = [
        {
          id: 'p-fence-retry',
          booking_id: 'bk-fr-01',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
        {
          id: 'p-fence-failed',
          booking_id: 'bk-ff-01',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 5,
          claim_token: null,
          claim_expires_at: null,
          scheduled_at: '2026-12-24T03:05:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:05:00.000Z',
          updated_at: '2026-12-24T03:05:00.000Z',
        },
      ];

      mockFetch
        .mockImplementationOnce(async (_url: string, init: any) => {
          const refId = JSON.parse(init.body).reference_id;
          const row = state.payouts.find((p) => p.id === refId)!;
          row.claim_token = TOKEN_B;
          row.status = 'PROCESSING';
          return new Response('boom', { status: 500 });
        })
        .mockImplementationOnce(async (_url: string, init: any) => {
          const refId = JSON.parse(init.body).reference_id;
          const row = state.payouts.find((p) => p.id === refId)!;
          row.claim_token = TOKEN_B;
          row.status = 'PROCESSING';
          return new Response('boom', { status: 500 });
        });

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toMatchObject({ skipped: 2, succeeded: 0, failed: 0 });
      expect(state.payouts[0].status).toBe('PROCESSING');
      expect(state.payouts[0].claim_token).toBe(TOKEN_B);
      expect(state.payouts[0].retry_count).toBe(0);
      expect(state.payouts[1].status).toBe('PROCESSING');
      expect(state.payouts[1].claim_token).toBe(TOKEN_B);
      expect(state.payouts[1].retry_count).toBe(5);
    });

    it('payout-engine: stale reclaim checks old claim_token and clears claim fields on INITIATED/ON_HOLD', async () => {
      state.payouts = [
        {
          id: 'p-reclaim-cas-miss',
          booking_id: 'bk-rcm-01',
          owner_id: 'o-1',
          status: 'PROCESSING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: 'pout_rcm',
          retry_count: 0,
          claim_token: OLD_TOKEN,
          claim_expires_at: '2026-12-24T03:50:00.000Z',
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:40:00.000Z',
        },
        {
          id: 'p-reclaim-init',
          booking_id: 'bk-ri-01',
          owner_id: 'o-1',
          status: 'PROCESSING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: 'pout_ri',
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:45:00.000Z',
        },
        {
          id: 'p-reclaim-hold',
          booking_id: 'bk-rh-01',
          owner_id: 'o-1',
          status: 'PROCESSING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          claim_token: OLD_TOKEN,
          claim_expires_at: '2026-12-24T03:46:00.000Z',
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:46:00.000Z',
        },
      ];

      state.onAfterSelect = (table, result) => {
        if (table === 'payouts' && result.some((r) => r.id === 'p-reclaim-cas-miss')) {
          state.payouts[0].claim_token = TOKEN_B;
        }
      };

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(res.status).toBe(207);
      const json = await res.json();
      expect(json).toMatchObject({ skipped: 1, reclaimed: 2, succeeded: 1, failed: 1 });
      expect(state.payouts[0].status).toBe('PROCESSING');
      expect(state.payouts[0].claim_token).toBe(TOKEN_B);
      expect(state.payouts[1].status).toBe('INITIATED');
      expect(state.payouts[1].claim_token).toBeNull();
      expect(state.payouts[1].claim_expires_at).toBeNull();
      expect(state.payouts[2].status).toBe('ON_HOLD');
      expect(state.payouts[2].claim_token).toBeNull();
      expect(state.payouts[2].claim_expires_at).toBeNull();
    });

    it('payout-engine: clears claim_token and claim_expires_at on PENDING retry release', async () => {
      state.payouts = [
        {
          id: 'p-clear-retry',
          booking_id: 'bk-cr-01',
          owner_id: 'o-1',
          status: 'PENDING',
          net_amount: 1000,
          fund_account_id: 'fa_123',
          rp_payout_id: null,
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          scheduled_at: '2026-12-24T03:00:00.000Z',
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      let tokenDuringFetch: string | null = null;
      let expiresDuringFetch: string | null = null;
      mockFetch.mockImplementationOnce(async () => {
        tokenDuringFetch = state.payouts[0].claim_token;
        expiresDuringFetch = state.payouts[0].claim_expires_at;
        return new Response('temporary failure', { status: 500 });
      });

      const res = await payoutEnginePOST(makeReq('/api/jobs/payout-engine'));
      expect(tokenDuringFetch).toMatch(UUID_RE);
      expect(expiresDuringFetch).toBeTruthy();
      expect(res.status).toBe(500);
      expect(state.payouts[0].status).toBe('PENDING');
      expect(state.payouts[0].claim_token).toBeNull();
      expect(state.payouts[0].claim_expires_at).toBeNull();
    });

    it('refund-retry: keeps rp_refund_id and schedules PENDING retry when Razorpay refund status is pending', async () => {
      state.refund_outbox = [
        {
          id: 'r-pending-status',
          booking_id: 'bk-ps-01',
          payment_id: 'pay_ps_01',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: null,
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockRazorpayRefund.mockResolvedValueOnce({ id: 'rfnd_pending_1', status: 'pending' });
      mockRazorpayRefundFetch.mockResolvedValueOnce({ id: 'rfnd_pending_1', status: 'pending' });

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(500);
      expect(mockSupabaseRpc).not.toHaveBeenCalled();
      expect(state.refund_outbox[0].status).toBe('PENDING');
      expect(state.refund_outbox[0].rp_refund_id).toBe('rfnd_pending_1');
      expect(state.refund_outbox[0].claim_token).toBeNull();
      expect(state.refund_outbox[0].next_retry_at).toBeTruthy();
    });

    it('refund-retry: halts to FAILED when persisted rp_refund_id resolves to failed on Razorpay fetch', async () => {
      state.refund_outbox = [
        {
          id: 'r-failed-fetch',
          booking_id: 'bk-ff-01',
          payment_id: 'pay_ff_01',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: 'rfnd_failed_1',
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockRazorpayRefundFetch.mockResolvedValueOnce({ id: 'rfnd_failed_1', status: 'failed' });

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(500);
      expect(mockRazorpayRefund).not.toHaveBeenCalled();
      expect(mockRazorpayRefundFetch).toHaveBeenCalledWith('rfnd_failed_1');
      expect(mockSupabaseRpc).not.toHaveBeenCalled();
      expect(state.refund_outbox[0].status).toBe('FAILED');
      expect(state.refund_outbox[0].claim_token).toBeNull();
    });

    it('refund-retry: skips finalization when transactional finalize_refund_claim_and_split reports claim ownership lost', async () => {
      state.refund_outbox = [
        {
          id: 'r-lost-finalize',
          booking_id: 'bk-lf-01',
          payment_id: 'pay_lf_01',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: 'rfnd_ok_1',
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockRazorpayRefundFetch.mockResolvedValueOnce({
        id: 'rfnd_ok_1',
        status: 'processed',
        payment_id: 'pay_lf_01',
        currency: 'INR',
        amount: 209000,
      });
      state.onBeforeUpdate = async (table, row, patch) => {
        if (table === 'refund_outbox' && patch.status === 'COMPLETED') {
          row.claim_token = '00000000-0000-4000-8000-999999999999';
        }
      };

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      const json = await res.json();
      expect(json.succeeded).toBe(0);
      expect(json.skipped).toBe(1);
      expect(state.refund_outbox[0].status).toBe('PROCESSING');
      expect(state.refund_outbox[0].claim_token).toBe('00000000-0000-4000-8000-999999999999');
    });

    it('refund-retry: keeps rp_refund_id and does NOT finalize on unknown Razorpay status', async () => {
      state.refund_outbox = [
        {
          id: 'r-unknown-status',
          booking_id: 'bk-us-01',
          payment_id: 'pay_us_01',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: 'rfnd_unknown_1',
          retry_count: 1,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockRazorpayRefundFetch.mockResolvedValueOnce({ id: 'rfnd_unknown_1' } as any);

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(500);
      expect(mockRazorpayRefund).not.toHaveBeenCalled();
      expect(mockSupabaseRpc).not.toHaveBeenCalled();
      expect(state.refund_outbox[0].status).toBe('PENDING');
      expect(state.refund_outbox[0].rp_refund_id).toBe('rfnd_unknown_1');
    });

    it('refund-retry: halts to FAILED on exact integer-paise, payment_id, or currency mismatch', async () => {
      state.refund_outbox = [
        {
          id: 'r-mismatch-paise',
          booking_id: 'bk-mm-01',
          payment_id: 'pay_mm_01',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: 'rfnd_mm_1',
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
        {
          id: 'r-mismatch-nonint',
          booking_id: 'bk-mm-02',
          payment_id: 'pay_mm_02',
          amount: 10.125,
          status: 'PENDING',
          rp_refund_id: 'rfnd_mm_2',
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockRazorpayRefundFetch
        .mockResolvedValueOnce({ id: 'rfnd_mm_1', status: 'processed', amount: 209001, currency: 'INR', payment_id: 'pay_mm_01' } as any);

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(500);
      expect(mockSupabaseRpc).not.toHaveBeenCalled();
      expect(state.refund_outbox[0].status).toBe('FAILED');
      expect(state.refund_outbox[1].status).toBe('FAILED');
    });

    it('refund-retry: reconciles lost-response refund via fetchMultipleRefund on retry without duplicate payments.refund', async () => {
      state.refund_outbox = [
        {
          id: 'r-lost-resp',
          booking_id: 'bk-lr-01',
          payment_id: 'pay_lr_01',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: null,
          retry_count: 1,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockRazorpayFetchMultipleRefund.mockResolvedValueOnce({
        items: [
          {
            id: 'rfnd_recovered_1',
            status: 'processed',
            amount: 209000,
            currency: 'INR',
            payment_id: 'pay_lr_01',
            receipt: 'refund_r-lost-resp',
          },
        ],
      });

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(200);
      expect(mockRazorpayRefund).not.toHaveBeenCalled();
      expect(mockSupabaseRpc).toHaveBeenCalledWith(
        'finalize_refund_claim_and_split',
        expect.objectContaining({ p_rp_refund_id: 'rfnd_recovered_1' })
      );
      expect(state.refund_outbox[0].status).toBe('COMPLETED');
    });

    it('refund-retry: rejects finalization when lock wait exceeds claim_expires_at (CLAIM_LEASE_EXPIRED)', async () => {
      state.refund_outbox = [
        {
          id: 'r-wait-expired',
          booking_id: 'bk-we-01',
          payment_id: 'pay_we_01',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: 'rfnd_we_1',
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockRazorpayRefundFetch.mockResolvedValueOnce({
        id: 'rfnd_we_1',
        status: 'processed',
        payment_id: 'pay_we_01',
        currency: 'INR',
        amount: 209000,
      });
      state.onBeforeUpdate = async (table, row, patch) => {
        if (table === 'refund_outbox' && patch.status === 'COMPLETED') {
          // Simulate waiting on FOR UPDATE lock beyond claim_expires_at
          row.claim_expires_at = new Date(Date.now() - 1000).toISOString();
        }
      };

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      const json = await res.json();
      expect(json.succeeded).toBe(0);
      expect(json.skipped).toBe(1);
      expect(state.refund_outbox[0].status).toBe('PROCESSING');
    });

    it('refund-retry: R11 lookup timeout or empty list after AMBIGUOUS_INITIATION never triggers blind duplicate payments.refund', async () => {
      state.refund_outbox = [
        {
          id: 'r-ambig-timeout',
          booking_id: 'bk-at-01',
          payment_id: 'pay_at_01',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: null,
          last_error: 'AMBIGUOUS_INITIATION: gateway socket timeout',
          retry_count: 1,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
        {
          id: 'r-ambig-empty',
          booking_id: 'bk-ae-01',
          payment_id: 'pay_ae_01',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: null,
          last_error: 'AMBIGUOUS_INITIATION: gateway socket timeout',
          retry_count: 1,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockRazorpayFetchMultipleRefund.mockImplementation(async (paymentId: string) => {
        if (paymentId === 'pay_at_01') {
          throw new Error('lookup timeout');
        }
        return { items: [] };
      });

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(500);
      expect(mockRazorpayRefund).not.toHaveBeenCalled();
      expect(mockSupabaseRpc).not.toHaveBeenCalled();
      expect(state.refund_outbox[0].status).toBe('PENDING');
      expect(state.refund_outbox[1].status).toBe('FAILED');
      expect(state.refund_outbox[1].last_error).toContain('CRITICAL_MANUAL_REVIEW');
    });

    it('refund-retry: R8 halts to FAILED on wrong parent payment_id or wrong currency', async () => {
      state.refund_outbox = [
        {
          id: 'r-wrong-pay',
          booking_id: 'bk-wp-01',
          payment_id: 'pay_expected_1',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: 'rfnd_wp_1',
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
        {
          id: 'r-wrong-curr',
          booking_id: 'bk-wc-01',
          payment_id: 'pay_wc_1',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: 'rfnd_wc_1',
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockRazorpayRefundFetch
        .mockResolvedValueOnce({ id: 'rfnd_wp_1', status: 'processed', payment_id: 'pay_other_999', currency: 'INR', amount: 209000 } as any)
        .mockResolvedValueOnce({ id: 'rfnd_wc_1', status: 'processed', payment_id: 'pay_wc_1', currency: 'USD', amount: 209000 } as any);

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(500);
      expect(mockSupabaseRpc).not.toHaveBeenCalled();
      expect(state.refund_outbox[0].status).toBe('FAILED');
      expect(state.refund_outbox[1].status).toBe('FAILED');
    });

    it('refund-retry: preserves AMBIGUOUS_INITIATION latch across lookup timeout -> empty list (zero blind duplicate refund)', async () => {
      state.refund_outbox = [
        {
          id: 'r-ambig-2hop',
          booking_id: 'bk-a2-01',
          payment_id: 'pay_a2_01',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: null,
          last_error: 'AMBIGUOUS_INITIATION: gateway socket timeout',
          retry_count: 1,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      // Hop 1: lookup timeout MUST preserve AMBIGUOUS_INITIATION prefix on last_error
      mockRazorpayFetchMultipleRefund.mockRejectedValueOnce(new Error('lookup timeout'));
      const res1 = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res1.status).toBe(500);
      expect(mockRazorpayRefund).not.toHaveBeenCalled();
      expect(state.refund_outbox[0].status).toBe('PENDING');
      expect(state.refund_outbox[0].last_error).toMatch(/^AMBIGUOUS_INITIATION:/);

      // Advance due time and run Hop 2: empty list MUST quarantine to FAILED, never call payments.refund
      state.refund_outbox[0].next_retry_at = null;
      mockRazorpayFetchMultipleRefund.mockResolvedValueOnce({ items: [] });
      const res2 = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res2.status).toBe(500);
      expect(mockRazorpayRefund).not.toHaveBeenCalled();
      expect(state.refund_outbox[0].status).toBe('FAILED');
      expect(state.refund_outbox[0].last_error).toContain('CRITICAL_MANUAL_REVIEW');
    });

    it('refund-retry: terminal finalizer rejection (PAYMENT_CAP_EXCEEDED) halts to FAILED instead of skipping with HTTP 200', async () => {
      state.refund_outbox = [
        {
          id: 'r-cap-reject',
          booking_id: 'bk-cr-01',
          payment_id: 'pay_cr_01',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: 'rfnd_cr_1',
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockSupabaseRpc.mockResolvedValueOnce({
        data: [{ applied: false, reason: 'PAYMENT_CAP_EXCEEDED' }],
        error: null,
      });

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(500);
      expect(state.refund_outbox[0].status).toBe('FAILED');
      expect(state.refund_outbox[0].last_error).toContain('PAYMENT_CAP_EXCEEDED');
    });

    it('refund-retry: strict decimal-string parseExactPaise rejects 10.000000001 and missing provider identity fields fail closed', async () => {
      state.refund_outbox = [
        {
          id: 'r-subpaise',
          booking_id: 'bk-sp-01',
          payment_id: 'pay_sp_01',
          amount: '10.000000001',
          status: 'PENDING',
          rp_refund_id: 'rfnd_sp_1',
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
        {
          id: 'r-missing-fields',
          booking_id: 'bk-mf-01',
          payment_id: 'pay_mf_01',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: 'rfnd_mf_1',
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockRazorpayRefundFetch.mockResolvedValueOnce({
        id: 'rfnd_mf_1',
        status: 'processed',
      } as any);

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(500);
      expect(mockSupabaseRpc).not.toHaveBeenCalled();
      expect(state.refund_outbox[0].status).toBe('FAILED');
      expect(state.refund_outbox[1].status).toBe('FAILED');
    });

    it('refund-retry: P0-05 uses authoritative claimed row when competing attempt writes rp_refund_id between select and claim', async () => {
      state.refund_outbox = [
        {
          id: 'r-stale-snap',
          booking_id: 'bk-ss-01',
          payment_id: 'pay_ss_01',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: null,
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      state.onAfterSelect = (table, result) => {
        if (table === 'refund_outbox' && result.some((r) => r.id === 'r-stale-snap')) {
          // Simulate competing worker persisting rp_refund_id and returning row to due PENDING before our claim
          state.refund_outbox[0].rp_refund_id = 'rfnd_peer_saved_1';
        }
      };

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(200);
      expect(mockRazorpayRefund).not.toHaveBeenCalled();
      expect(mockRazorpayRefundFetch).toHaveBeenCalledWith('rfnd_peer_saved_1');
      expect(mockSupabaseRpc).toHaveBeenCalledWith(
        'finalize_refund_claim_and_split',
        expect.objectContaining({ p_rp_refund_id: 'rfnd_peer_saved_1' })
      );
      expect(state.refund_outbox[0].status).toBe('COMPLETED');
    });

    it('refund-retry: P0-06 rejects synthetic ref_mock_ reference under non-demo real settlement config', async () => {
      state.refund_outbox = [
        {
          id: 'r-mock-ref',
          booking_id: 'bk-mr-01',
          payment_id: 'pay_mr_01',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: 'ref_mock_12345678901234',
          retry_count: 0,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(500);
      expect(mockRazorpayRefund).not.toHaveBeenCalled();
      expect(mockRazorpayRefundFetch).not.toHaveBeenCalled();
      expect(mockSupabaseRpc).not.toHaveBeenCalled();
      expect(state.refund_outbox[0].status).toBe('FAILED');
      expect(state.refund_outbox[0].last_error).toContain('CRITICAL_MANUAL_REVIEW');
    });

    it('refund-retry: rejects conflicting cross-page note vs receipt matches in fetchMultipleRefund', async () => {
      state.refund_outbox = [
        {
          id: 'r-xpage-conflict',
          booking_id: 'bk-xc-01',
          payment_id: 'pay_xc_01',
          amount: 2090,
          status: 'PENDING',
          rp_refund_id: null,
          retry_count: 1,
          claim_token: null,
          claim_expires_at: null,
          next_retry_at: null,
          created_at: '2026-12-24T03:00:00.000Z',
          updated_at: '2026-12-24T03:00:00.000Z',
        },
      ];
      mockRazorpayFetchMultipleRefund.mockImplementationOnce(async () => ({
        items: [
          {
            id: 'rfnd_note_1',
            status: 'processed',
            payment_id: 'pay_xc_01',
            currency: 'INR',
            amount: 209000,
            notes: { outbox_id: 'r-xpage-conflict' },
          },
          {
            id: 'rfnd_rcpt_2',
            status: 'processed',
            payment_id: 'pay_xc_01',
            currency: 'INR',
            amount: 209000,
            receipt: 'refund_r-xpage-conflict',
          },
        ],
      }));

      const res = await refundRetryPOST(makeReq('/api/jobs/refund-retry'));
      expect(res.status).toBe(500);
      expect(mockRazorpayRefund).not.toHaveBeenCalled();
      expect(mockSupabaseRpc).not.toHaveBeenCalled();
      expect(state.refund_outbox[0].status).toBe('FAILED');
      expect(state.refund_outbox[0].last_error).toContain('Conflicting matching Razorpay refunds');
    });
  });
});
