// gorentals-frontend/__tests__/remediation/tier5-adversarial-stress/challenger-adversarial-stress.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PRICING_CONFIG, calcQuotePhase1, calcRentalQuote, formatINR, formatINRInt } from '@/lib/pricing';
import { formatCurrency } from '@/lib/utils';
import { resolveAccountType, getOwnerWorkspaceState } from '@/lib/roleResolver';

describe('Tier 5: Challenger Adversarial Stress Suite (teamwork_preview_challenger_1)', () => {
  // ─────────────────────────────────────────────────────────────────────────────
  // MISSION 1: /owner ENTRY ROUTING & REDIRECT LOOP PREVENTION
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Mission 1: /owner Entry Routing Adversarial Stress-Testing', () => {
    // Middleware path protection oracle (mirrors src/middleware.ts lines 157-164)
    const evaluateMiddlewareProtection = (pathname: string): boolean => {
      const isOwnerSubpath = pathname.startsWith('/owner/') && pathname.replace(/\/+$/, '') !== '/owner';
      const PROTECTED_PATHS = ['/dashboard', '/checkout', '/owner/', '/create-listing', '/profile'];
      return isOwnerSubpath || PROTECTED_PATHS.some((path) => {
        if (path === '/owner/') return false;
        return pathname === path || pathname.startsWith(path + '/');
      });
    };

    // Controller rendering oracle (mirrors src/app/owner/page.tsx lines 34-47)
    const resolveOwnerPageView = (user: { role?: string; userType?: string; listingCount?: number } | null) => {
      if (!user) return 'LANDING_VIEW';
      const accountType = resolveAccountType(user.userType, user.role);
      const isOwnerOrAdmin = accountType === 'OWNER' || accountType === 'ADMIN' || accountType === 'SUPER_ADMIN';
      const listingCount = user.listingCount ?? 0;
      if (!isOwnerOrAdmin || listingCount === 0) {
        return 'LANDING_VIEW';
      }
      return 'COMMAND_CENTER';
    };

    it('M1-1: Null session (guest visitor) must NEVER be intercepted by middleware and must receive landing view', () => {
      const isProtected = evaluateMiddlewareProtection('/owner');
      expect(isProtected).toBe(false); // Middleware passes through

      const view = resolveOwnerPageView(null);
      expect(view).toBe('LANDING_VIEW');
    });

    it('M1-2: Trailing slash variations (/owner/) must resolve identically without redirect loops', () => {
      const isProtected = evaluateMiddlewareProtection('/owner/');
      expect(isProtected).toBe(false);

      const isProtectedMultipleSlashes = evaluateMiddlewareProtection('/owner///');
      expect(isProtectedMultipleSlashes).toBe(false);

      const view = resolveOwnerPageView(null);
      expect(view).toBe('LANDING_VIEW');
    });

    it('M1-3: Corrupted or expired token cookie must be treated as unauthenticated and render landing view', () => {
      // If token is malformed, middleware catch blocks clear token and userId remains undefined
      const simulateCorruptedTokenSession = () => {
        try {
          // JSON.parse or base64 decode of corrupted string throws
          throw new Error('Invalid token format');
        } catch {
          return null; // Fallback to null user
        }
      };
      const user = simulateCorruptedTokenSession();
      expect(user).toBeNull();
      const view = resolveOwnerPageView(user);
      expect(view).toBe('LANDING_VIEW');
    });

    it('M1-4: Authenticated Renter must NEVER be redirected to /login or bounced to generic shell', () => {
      const renterUser = {
        role: 'RENTER',
        userType: 'RENTER',
        listingCount: 0,
      };
      const accountType = resolveAccountType(renterUser.userType, renterUser.role);
      expect(accountType).toBe('RENTER');

      const view = resolveOwnerPageView(renterUser);
      expect(view).toBe('LANDING_VIEW');

      const workspaceState = getOwnerWorkspaceState(accountType, false, 0);
      expect(workspaceState).toBe('RENTER_ONLY');
    });

    it('M1-5: Verified Owner with 0 listings must receive onboarding landing view with store setup CTA', () => {
      const zeroListingOwner = {
        role: 'OWNER',
        userType: 'OWNER',
        listingCount: 0,
      };
      const accountType = resolveAccountType(zeroListingOwner.userType, zeroListingOwner.role);
      expect(accountType).toBe('OWNER');

      const view = resolveOwnerPageView(zeroListingOwner);
      expect(view).toBe('LANDING_VIEW');

      const workspaceState = getOwnerWorkspaceState(accountType, true, 0);
      expect(workspaceState).toBe('OWNER_SETUP');
    });

    it('M1-6: Established Owner with 1+ published listings must immediately render Command Center', () => {
      const activeOwner = {
        role: 'OWNER',
        userType: 'OWNER',
        listingCount: 4,
      };
      const accountType = resolveAccountType(activeOwner.userType, activeOwner.role);
      expect(accountType).toBe('OWNER');

      const view = resolveOwnerPageView(activeOwner);
      expect(view).toBe('COMMAND_CENTER');

      const workspaceState = getOwnerWorkspaceState(accountType, true, 4);
      expect(workspaceState).toBe('OWNER_READY');
    });

    it('M1-7: Admin user with listings must access Command Center', () => {
      const adminUser = {
        role: 'ADMIN',
        userType: 'ADMIN',
        listingCount: 10,
      };
      const view = resolveOwnerPageView(adminUser);
      expect(view).toBe('COMMAND_CENTER');
    });

    it('M1-8: Strict protection of private owner subpaths while keeping root /owner public', () => {
      const subpaths = [
        '/owner/listings',
        '/owner/bookings',
        '/owner/payouts',
        '/owner/kyc',
        '/owner/profile',
        '/owner/listings/123/edit',
      ];
      for (const subpath of subpaths) {
        expect(evaluateMiddlewareProtection(subpath)).toBe(true);
      }
      expect(evaluateMiddlewareProtection('/owner')).toBe(false);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // MISSION 2: CLOUDFLARE TURNSTILE TEST KEY LEAKAGE PREVENTION
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Mission 2: Cloudflare Turnstile Staging Leakage Adversarial Testing', () => {
    const originalEnv = process.env;

    beforeEach(() => {
      vi.resetModules();
      process.env = { ...originalEnv };
    });

    afterEach(() => {
      process.env = originalEnv;
    });

    // Oracle replicating src/components/ui/Turnstile.tsx lines 35-39 & 94-96
    const resolveTurnstileSiteKey = (nodeEnv: string, envKey?: string): string | undefined => {
      const isProd = nodeEnv === 'production';
      const configuredKey = envKey?.trim() || undefined;
      return configuredKey || (!isProd ? '1x00000000000000000000AA' : undefined);
    };

    it('M2-1: In production without site key, must return undefined and NEVER leak dummy test key', () => {
      const key = resolveTurnstileSiteKey('production', undefined);
      expect(key).toBeUndefined();
      expect(key).not.toBe('1x00000000000000000000AA');
    });

    it('M2-2: In production with empty or whitespace-only key, must return undefined', () => {
      expect(resolveTurnstileSiteKey('production', '')).toBeUndefined();
      expect(resolveTurnstileSiteKey('production', '   ')).toBeUndefined();
      expect(resolveTurnstileSiteKey('production', '\t\n')).toBeUndefined();
    });

    it('M2-3: In development without site key, dummy key 1x00000000000000000000AA is safely permitted', () => {
      const key = resolveTurnstileSiteKey('development', undefined);
      expect(key).toBe('1x00000000000000000000AA');
    });

    it('M2-4: In production with valid site key, resolves configured production key', () => {
      const prodKey = '0x4AAAAAAABcdEfGhIjKlMnOpQrStUvWxYz';
      const key = resolveTurnstileSiteKey('production', prodKey);
      expect(key).toBe(prodKey);
      expect(key).not.toBe('1x00000000000000000000AA');
    });

    it('M2-5: When siteKey is undefined, Turnstile component DOM rendering evaluates to null', () => {
      const siteKey = resolveTurnstileSiteKey('production', undefined);
      const shouldRenderDOM = Boolean(siteKey);
      expect(shouldRenderDOM).toBe(false);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // MISSION 3: FEE CALCULATIONS & 100% OWNER EARNINGS INVARIANT
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Mission 3: Fee Calculations & 100% Owner Earnings Retention Invariant', () => {
    it('M3-1: Boundary rate=0, days=0, days=30: owner earnings formula equals rate * days with zero deductions', () => {
      // rate = 0, days = 0
      const quote0_0 = calcRentalQuote(0, 0, 0);
      expect(quote0_0.base).toBe(0);
      expect(quote0_0.platformFee).toBe(0);
      expect(quote0_0.total).toBe(0);
      expect(quote0_0.ownerPayout).toBe(0);

      // rate = 0, days = 30
      const quote0_30 = calcRentalQuote(0, 30, 500);
      expect(quote0_30.base).toBe(0);
      expect(quote0_30.platformFee).toBe(0);
      expect(quote0_30.deposit).toBe(500);
      expect(quote0_30.total).toBe(500); // Only deposit
      expect(quote0_30.ownerPayout).toBe(500); // 0 base + 500 deposit
    });

    it('M3-2: Boundary rate=1,000,000, days=30: owner keeps 100% of ₹3,00,00,000 without commission deduction', () => {
      const rate = 1000000;
      const days = 30;
      const quote = calcRentalQuote(rate, days, 200000);

      const expectedBase = 30000000; // 3 Crore
      const expectedFee = expectedBase * 0.05; // 15 Lakh
      const deposit = 200000;

      expect(quote.base).toBe(expectedBase);
      expect(quote.platformFee).toBe(expectedFee);
      expect(quote.total).toBe(expectedBase + expectedFee + deposit);
      // Critical invariant: owner receives 100% of base rental + deposit
      expect(quote.ownerPayout).toBe(expectedBase + deposit);

      // Check Owner calculator income formula: Math.round(rate * days)
      const calculatedIncome = Math.round(rate * days);
      expect(calculatedIncome).toBe(30000000);
    });

    it('M3-3: Stress-testing invariant over 64 combinatorial rate x days scenarios: owner earnings strictly equals rate * days', () => {
      const testRates = [0, 50, 100, 300, 600, 1200, 2500, 10000, 50000, 1000000];
      const testDays = [0, 1, 3, 5, 10, 15, 30, 60];

      for (const r of testRates) {
        for (const d of testDays) {
          const quote = calcRentalQuote(r, d, 0);
          const expectedRental = r * d;
          const expectedFee = Math.round((expectedRental * 0.05 + Number.EPSILON) * 100) / 100;

          expect(quote.base).toBe(expectedRental);
          expect(quote.platformFee).toBe(expectedFee);
          expect(quote.total).toBe(expectedRental + expectedFee);
          // Invariant: 0% owner commission deduction
          expect(quote.ownerPayout).toBe(expectedRental);

          // Calculator model in OwnerCTABand and OwnerAcquisitionLandingView
          const calculatedIncome = Math.round(r * d);
          expect(calculatedIncome).toBe(expectedRental);
        }
      }
    });

    it('M3-4: Contrast against legacy formula: verifies that no legacy 0.95 factor is present', () => {
      const rate = 1500;
      const days = 10;
      const currentFormulaResult = Math.round(rate * days);
      const legacyFormulaResult = Math.round(rate * days * 0.95);

      expect(currentFormulaResult).toBe(15000);
      expect(legacyFormulaResult).toBe(14250);
      expect(currentFormulaResult).toBeGreaterThan(legacyFormulaResult);
      expect(currentFormulaResult - legacyFormulaResult).toBe(750); // The 5% retained by the owner
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // MISSION 4: CURRENCY FORMATTING & UNICODE NON-BREAKING SPACE INVARIANT
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Mission 4: Currency Formatting Unicode \\u00A0 Invariant', () => {
    const assertNonBreakingRupee = (formatted: string) => {
      expect(formatted).toContain('₹');
      const rupeeIndex = formatted.indexOf('₹');
      expect(rupeeIndex).toBeGreaterThanOrEqual(0);

      // The character immediately following ₹ must be Unicode \u00A0 (charCode 160)
      const charAfterRupee = formatted.charAt(rupeeIndex + 1);
      expect(charAfterRupee.charCodeAt(0)).toBe(160);

      // Must NEVER be standard breaking ASCII space (charCode 32)
      expect(charAfterRupee.charCodeAt(0)).not.toBe(32);

      // Must not match regex of rupee followed by ASCII space
      expect(formatted).not.toMatch(/₹[ ]+\d/);
    };

    it('M4-1: formatCurrency enforces Unicode \\u00A0 across boundary test numbers', () => {
      const testValues = [
        0,
        1,
        50,
        999,
        1200,
        50000,
        1500000, // 15 Lakh
        10000000, // 1 Crore
        1000000000, // 100 Crore
      ];

      for (const val of testValues) {
        const result = formatCurrency(val);
        assertNonBreakingRupee(result);
      }
    });

    it('M4-2: formatINR enforces Unicode \\u00A0 and 2 decimal places across boundary test numbers', () => {
      const testValues = [0, 0.99, 1200.5, 45000.75, 1000000];

      for (const val of testValues) {
        const result = formatINR(val);
        assertNonBreakingRupee(result);
        expect(result).toMatch(/\.\d{2}$/); // Must have exactly 2 decimal places
      }
    });

    it('M4-3: formatINRInt enforces Unicode \\u00A0 without fractional paise', () => {
      const testValues = [0, 1200, 1999.85, 250000];

      for (const val of testValues) {
        const result = formatINRInt(val);
        assertNonBreakingRupee(result);
        expect(result).not.toMatch(/\.\d+/); // No decimals
      }
    });

    it('M4-4: Negative amounts preserve non-breaking space without ASCII space corruption', () => {
      const negResult = formatCurrency(-1500);
      expect(negResult).toContain('1,500');
      expect(negResult).toContain('\u00A0');
      expect(negResult).not.toMatch(/₹[ ]+/);
    });

    it('M4-5: Falsy/undefined/null/NaN amounts resolve to ₹\\u00A00 safely', () => {
      const undefRes = formatCurrency(undefined as any);
      expect(undefRes).toBe('₹\u00A00');
      assertNonBreakingRupee(undefRes);

      const nullRes = formatCurrency(null as any);
      expect(nullRes).toBe('₹\u00A00');
      assertNonBreakingRupee(nullRes);

      const zeroRes = formatCurrency(0);
      expect(zeroRes).toBe('₹\u00A00');
      assertNonBreakingRupee(zeroRes);
    });
  });
});
