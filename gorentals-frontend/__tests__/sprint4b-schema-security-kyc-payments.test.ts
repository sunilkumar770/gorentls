import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { PRICING_CONFIG, getIndianFinancialYear } from '@/lib/pricing';

const repoRoot = path.resolve(process.cwd(), '..');

function futureISTDate(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
}

describe('Sprint 4B: Schema, RLS Security, Pricing, Booking Lock & PR #21 Follow-Ups', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Canonical Pricing & Indian Financial Year (F-17, F-31)', () => {
    it('enforces 20% advance, 5% platform fee, 0% owner commission, 0% GST', () => {
      expect(PRICING_CONFIG.ADVANCE_PCT).toBe(0.2);
      expect(PRICING_CONFIG.PLATFORM_FEE_RATE).toBe(0.05);
      expect(PRICING_CONFIG.OWNER_COMMISSION).toBe(0.0);
      expect(PRICING_CONFIG.GST_RATE).toBe(0.0);
    });

    it('computes April 1 - March 31 Indian Financial Year in IST accurately', () => {
      expect(getIndianFinancialYear(new Date('2026-03-31T10:00:00+05:30'))).toBe('2025-2026');
      expect(getIndianFinancialYear(new Date('2026-04-01T00:05:00+05:30'))).toBe('2026-2027');
      expect(getIndianFinancialYear(new Date('2026-12-08T12:00:00+05:30'))).toBe('2026-2027');
    });
  });

  describe('2. Database Migration Security & Payout Unification (F-03, F-04, F-07, Supabase Audit)', () => {
    const migrationPath = path.join(
      repoRoot,
      'supabase',
      'migrations',
      '20261208193000_sprint4b_rls_security_and_payout_unification.sql'
    );
    const sql = fs.readFileSync(migrationPath, 'utf8');

    it('drops client write policies on owner_payout_accounts and user_subscriptions and hardens triggers', () => {
      expect(sql).toContain('DROP POLICY IF EXISTS "Users can manage their own payout account" ON public.owner_payout_accounts');
      expect(sql).toContain('REVOKE INSERT, UPDATE, DELETE ON public.owner_payout_accounts FROM anon, authenticated');
      expect(sql).toContain('BEFORE INSERT OR UPDATE ON public.owner_payout_accounts');
      expect(sql).toContain('DROP POLICY IF EXISTS "Users can update their own subscriptions" ON public.user_subscriptions');
      expect(sql).toContain('DROP POLICY IF EXISTS "Users can insert their own subscriptions" ON public.user_subscriptions');
    });

    it('drops legacy wide-open reviews policies and sets security_invoker on public/audit views', () => {
      expect(sql).toContain('DROP POLICY IF EXISTS "Reviews are viewable by everyone" ON public.reviews');
      expect(sql).toContain('DROP POLICY IF EXISTS "Renters can create reviews" ON public.reviews');
      expect(sql).toContain('DROP POLICY IF EXISTS "Renters can update their own reviews" ON public.reviews');
      expect(sql).toContain('SET (security_invoker = true)');
      expect(sql).toContain('REVOKE SELECT ON public.users_public FROM anon');
      expect(sql).toContain('REVOKE ALL ON public.schema_columns FROM anon, authenticated, PUBLIC');
    });

    it('sets rentals-evidence bucket private and enforces 0.1% 194-O TDS + ADVANCE_HELD support', () => {
      expect(sql).toMatch(/UPDATE\s+storage\.buckets\s+SET\s+public\s*=\s*false\s+WHERE\s+id\s*=\s*'rentals-evidence'/i);
      expect(sql).toMatch(/v_tds_rate[\s\S]{0,30}:=\s*0\.001/);
      expect(sql).toContain('ADVANCE_HELD');
      expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
    });

    it('removes allowlists and adds pagination in verify_schema_contract.js', () => {
      const verifier = fs.readFileSync(
        path.join(repoRoot, 'scripts', 'verify_schema_contract.js'),
        'utf8'
      );
      expect(verifier).toContain('.range(');
      expect(verifier).not.toContain('pendingMigrationTables');
      expect(verifier).not.toContain('pendingMigrationColumns');

      const pkg = JSON.parse(
        fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')
      );
      expect(pkg.scripts['verify:schema']).toBe('node ../scripts/verify_schema_contract.js');
      expect(pkg.dependencies['html2pdf.js']).toBeUndefined();
    });
  });

  describe('3. Launch State Fail-Closed & Booking Lock API Spine (F-04, F-24)', () => {
    it('fails closed when compliance_gates or feature_flags fail to load', async () => {
      vi.resetModules();
      vi.doMock('@/lib/supabase-admin', () => ({
        getSupabaseAdminClient: () => {
          throw new Error('DB unavailable');
        },
      }));
      const { getPlatformLaunchState } = await import('@/lib/compliance/launchState');
      const state = await getPlatformLaunchState();
      expect(state.allGatesPassed).toBe(false);
      expect(state.paymentsEnabled).toBe(false);
      expect(state.vehicleCheckoutEnabled).toBe(false);
      expect(state.launchMode).toBe('locked');
    });

    it('rejects self-booking with 403 on POST /api/bookings/lock', async () => {
      vi.resetModules();
      const userId = '11111111-1111-4111-8111-111111111111';
      const listingId = '22222222-2222-4222-8222-222222222222';
      vi.doMock('@/lib/compliance/launchState', () => ({
        getPlatformLaunchState: async () => ({
          bookingsEnabled: true,
          paymentsEnabled: true,
          allGatesPassed: true,
          paymentsFrozen: false,
          vehicleCheckoutEnabled: false,
          launchMode: 'production_enabled',
        }),
      }));
      vi.doMock('@/lib/auth/requireSession', () => ({
        requireSession: async () => ({
          session: { userId, email: 'owner@test.com', userType: 'OWNER', isActive: true },
          errorResponse: null,
        }),
      }));
      vi.doMock('@/lib/supabase-admin', () => ({
        getSupabaseAdminClient: () => ({
          from: () => ({
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: listingId,
                    owner_id: userId,
                    status: 'active',
                    is_published: true,
                    is_available: true,
                    is_bookable: true,
                    verification_status: 'VERIFIED',
                    owner_kyc_eligible: true,
                  },
                  error: null,
                }),
              }),
            }),
          }),
          rpc: vi.fn(),
        }),
      }));

      const { POST } = await import('@/app/api/bookings/lock/route');
      const req = new NextRequest('https://www.gorentls.com/api/bookings/lock', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          listingId,
          rentalMode: 'SELF_DRIVE',
          startDate: futureISTDate(10),
          endDate: futureISTDate(12),
        }),
      });
      const res = await POST(req);
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.code).toBe('SELF_BOOKING');
    });
  });

  describe('4. PR #21 Follow-Ups & Handover/Escrow Safety Invariants', () => {
    it('verifies actions/auth.ts sets httpOnly: true on gorentals_token', () => {
      const authSrc = fs.readFileSync(
        path.join(process.cwd(), 'src', 'app', 'actions', 'auth.ts'),
        'utf8'
      );
      const setIdx = authSrc.indexOf("cookieStore.set('gorentals_token'");
      expect(setIdx).toBeGreaterThan(-1);
      const snippet = authSrc.slice(setIdx, setIdx + 400);
      expect(snippet).toContain('httpOnly: true');
    });

    it('verifies actions/escrow.ts checks DB user_type rather than rejecting stale JWT claims early', () => {
      const escrowSrc = fs.readFileSync(
        path.join(process.cwd(), 'src', 'app', 'actions', 'escrow.ts'),
        'utf8'
      );
      const dbSelectIdx = escrowSrc.indexOf(".select('id, user_type, is_active')");
      const jwtCheckIdx = escrowSrc.indexOf("claims.role !== 'ADMIN'");
      expect(dbSelectIdx).toBeGreaterThan(-1);
      expect(jwtCheckIdx).toBeGreaterThan(dbSelectIdx);
    });

    it('verifies actions/bookings.ts handoverBookingAction never overwrites escrow_status to NOT_HELD', () => {
      const bookingsSrc = fs.readFileSync(
        path.join(process.cwd(), 'src', 'app', 'actions', 'bookings.ts'),
        'utf8'
      );
      const fnIdx = bookingsSrc.indexOf('export async function handoverBookingAction');
      expect(fnIdx).toBeGreaterThan(-1);
      const fnBody = bookingsSrc.slice(fnIdx, fnIdx + 4500);
      expect(fnBody).not.toContain("escrow_status: 'NOT_HELD'");
    });

    it('verifies reconciliationRunner.ts does not select removed deposit_amount column', () => {
      const reconSrc = fs.readFileSync(
        path.join(process.cwd(), 'src', 'services', 'reconciliationRunner.ts'),
        'utf8'
      );
      expect(reconSrc).not.toContain('deposit_amount');
    });

    it('verifies taxConfig, invoicePdf, and vehicle V2 410 quarantine invariants', async () => {
      const { VEHICLE_TAX_CONFIG } = await import('@/config/taxConfig');
      expect(VEHICLE_TAX_CONFIG.TOKEN_ADVANCE_PERCENTAGE).toBe(0.2);

      const invoiceSrc = fs.readFileSync(
        path.join(process.cwd(), 'src', 'services', 'invoicePdf.tsx'),
        'utf8'
      );
      expect(invoiceSrc).not.toContain('P2P');
      expect(invoiceSrc).not.toContain('Hyderabad, India');
      expect(invoiceSrc).toContain('Commercial Travel Fleet Marketplace');

      const prevFlag = process.env.ENABLE_VEHICLE_V2_PAYMENTS;
      process.env.ENABLE_VEHICLE_V2_PAYMENTS = 'false';
      try {
        const { POST: vehicleCheckoutPost } = await import('@/app/api/payments/vehicle/checkout/route');
        const res = await vehicleCheckoutPost(
          new NextRequest('https://www.gorentls.com/api/payments/vehicle/checkout', {
            method: 'POST',
            body: '{}',
          })
        );
        expect(res.status).toBe(410);
      } finally {
        if (prevFlag === undefined) delete process.env.ENABLE_VEHICLE_V2_PAYMENTS;
        else process.env.ENABLE_VEHICLE_V2_PAYMENTS = prevFlag;
      }
    });
  });
});
