import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { generateTestJWT } from './helpers/mockHarness';

const {
  mockFrom,
  mockAdminFrom,
  mockRpc,
  mockResolveServerAuthSession,
  mockClient,
  mockAdminClient,
} = vi.hoisted(() => {
  const from = vi.fn();
  const adminFrom = vi.fn();
  const rpc = vi.fn();
  const resolveSession = vi.fn();
  const client: any = {
    from: (...args: any[]) => from(...args),
    rpc: (...args: any[]) => rpc(...args),
    auth: {
      getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
    },
  };
  const adminClient: any = {
    from: (...args: any[]) => adminFrom(...args),
    rpc: (...args: any[]) => rpc(...args),
    auth: {
      getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
    },
  };
  return {
    mockFrom: from,
    mockAdminFrom: adminFrom,
    mockRpc: rpc,
    mockResolveServerAuthSession: resolveSession,
    mockClient: client,
    mockAdminClient: adminClient,
  };
});

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [] })),
  headers: vi.fn(async () => new Map()),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: mockClient,
  getSupabaseAdminClient: () => mockAdminClient,
  getSupabaseServerClient: () => mockClient,
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => mockAdminClient,
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => mockAdminClient,
}));

vi.mock('@/lib/auth', () => ({
  resolveServerAuthSession: (...args: any[]) => mockResolveServerAuthSession(...args),
}));

import { baseMiddleware } from '@/middleware';
import { POST as registerTokenPost } from '@/app/api/notifications/register-token/route';
import { getListingReviews } from '@/services/reviews';
import { verifyTurnstileToken } from '@/lib/turnstile';

const VALID_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';
const OWNER_ID = '11111111-1111-4111-a111-111111111111';

describe('Track 7 — Automated Contract Audit Fixes', () => {
  const repoRoot = path.resolve(process.cwd(), '..');

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'mock-anon-key');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key');
    vi.stubEnv('SUPABASE_JWT_SECRET', VALID_SECRET);
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'test-turnstile-secret');
    vi.stubEnv('NODE_ENV', 'test');
    vi.clearAllMocks();
    mockFrom.mockReset();
    mockAdminFrom.mockReset();
    mockRpc.mockReset();
    mockResolveServerAuthSession.mockResolvedValue(null);
  });

  it('Migration #133 enforces bounded RPCs, removes renter PII leak, and guards trigger OLD.* on INSERT', () => {
    const migPath = path.join(
      repoRoot,
      'supabase',
      'migrations',
      '20261214180000_track7_contract_hardening_and_fixes.sql'
    );
    expect(fs.existsSync(migPath)).toBe(true);
    const sql = fs.readFileSync(migPath, 'utf8');

    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION\s+public\.get_public_listing_owners/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION\s+public\.get_public_store_summary/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION\s+public\.get_listing_review_stats/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION\s+public\.get_public_user_display_names/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION\s+public\.sync_owner_account_to_profiles/i);
    expect(sql).toContain('p_owner_ids[1:100]');
    expect(sql).toContain('p_listing_ids[1:100]');
    expect(sql).toContain('p_user_ids[1:100]');
    expect(sql).toMatch(/TG_OP\s*=\s*'INSERT'\s+OR\s+OLD\.onboarding_status/i);
    expect(sql).toMatch(/NOTIFY\s+pgrst\s*,\s*'reload schema'/i);
  });

  it('middleware.ts promotes stale RENTER JWT to OWNER via Edge DB role lookup for /api/owner/* requests', async () => {
    const staleRenterJwt = generateTestJWT(
      { sub: OWNER_ID, userType: 'RENTER', role: 'RENTER', email: 'promoted@gorentls.com' },
      VALID_SECRET
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: any) => {
        if (String(url).includes('/rest/v1/users')) {
          return {
            ok: true,
            json: async () => [{ user_type: 'OWNER', is_active: true }],
          } as any;
        }
        return { ok: true, json: async () => [] } as any;
      })
    );

    const req = new NextRequest('https://www.gorentls.com/api/owner/payout-methods/upi', {
      method: 'POST',
      headers: {
        cookie: `gorentals_token=${staleRenterJwt}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ upi_id: 'owner@okaxis' }),
    });

    const res = await baseMiddleware(req);
    expect(res.status).not.toBe(403);
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(res.headers.get('x-middleware-request-x-user-role')).toBe('OWNER');
  });

  it('POST /api/notifications/register-token upserts user_push_devices using composite PK onConflict: user_id,device_installation_id', async () => {
    const token = generateTestJWT(
      { sub: OWNER_ID, userType: 'RENTER', role: 'RENTER', email: 'renter@gorentls.com' },
      VALID_SECRET
    );
    mockResolveServerAuthSession.mockResolvedValue({ userId: OWNER_ID, role: 'RENTER', userType: 'RENTER', token });

    let capturedConflict: string | undefined;
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: OWNER_ID, email: 'renter@gorentls.com', user_type: 'RENTER', is_active: true },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'user_push_devices') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
          upsert: (_payload: any, opts?: { onConflict?: string }) => {
            capturedConflict = opts?.onConflict;
            return Promise.resolve({ data: null, error: null });
          },
        };
      }
      return {};
    });

    const req = new NextRequest('http://localhost:3000/api/notifications/register-token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        device_installation_id: 'device-abc-123456',
        expo_push_token: 'ExponentPushToken[testtoken123]',
        platform: 'android',
      }),
    });

    const res = await registerTokenPost(req);
    expect(res.status).toBe(200);
    expect(capturedConflict).toBe('user_id,device_installation_id');
  });

  it('getListingReviews hydrates reviewer names via get_public_user_display_names RPC without querying users_public', async () => {
    const reviewerId = '22222222-2222-4222-a222-222222222222';
    const queriedTables: string[] = [];

    mockFrom.mockImplementation((table: string) => {
      queriedTables.push(table);
      if (table === 'reviews') {
        return {
          select: () => ({
            eq: () => ({
              eq: () =>
                Promise.resolve({
                  data: [
                    {
                      id: 'rev-1',
                      booking_id: 'bkg-1',
                      reviewer_id: reviewerId,
                      reviewee_id: OWNER_ID,
                      rating: 5,
                      comment: 'Great car',
                      review_text: 'Great car',
                      moderation_status: 'APPROVED',
                      created_at: new Date().toISOString(),
                    },
                  ],
                  error: null,
                }),
            }),
          }),
        };
      }
      return {};
    });

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'get_public_reviews') {
        return { data: null, error: { code: 'PGRST202', message: 'fallback' } };
      }
      if (fnName === 'get_public_user_display_names') {
        return {
          data: [
            { user_id: reviewerId, display_name: 'Aarav Sharma' },
            { user_id: OWNER_ID, display_name: 'Sunil Fleet' },
          ],
          error: null,
        };
      }
      return { data: [], error: null };
    });

    const reviews = await getListingReviews('33333333-3333-4333-a333-333333333333');
    expect(reviews).toHaveLength(1);
    expect(reviews[0].reviewerName).toBe('Aarav Sharma');
    expect(reviews[0].revieweeName).toBe('Sunil Fleet');
    expect(queriedTables).not.toContain('users_public');
  });

  it('verifyTurnstileToken fails closed gracefully on non-JSON 502 HTML responses instead of throwing SyntaxError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 502,
        json: async () => {
          throw new SyntaxError('Unexpected token < in JSON');
        },
      }))
    );

    const res = await verifyTurnstileToken('dummy-token', '127.0.0.1');
    expect(res.success).toBe(false);
    expect(res.errorCodes).toContain('turnstile-invalid-response');
  });
});
