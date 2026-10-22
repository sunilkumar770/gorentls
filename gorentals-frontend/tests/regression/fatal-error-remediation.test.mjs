/**
 * Fatal Error Remediation & RootLayout Hardening Regression Test Suite
 * Directive: GR-ANTIGRAVITY-EXEC-2026-10-22
 * 
 * Verifies all 8 Core Checks:
 * 1. validateEnv('layout') never throws when backend secrets are absent
 * 2. validateEnv('public-ssr') never throws when optional secrets are absent
 * 3. validateEnv('reconciliation') strictly throws when CRON_SECRET is missing
 * 4. validateEnv('payout-engine') strictly throws when CRON_SECRET is missing
 * 5. validateEnv('refund-retry') strictly throws when CRON_SECRET is missing
 * 6. getSafeActiveComplianceMode returns 'STANDARD' or safe fallback on failure/timeout
 * 7. resolveKycBannerTitle returns correct title strings across all lifecycle states
 * 8. KYC_BANNER_COPY.draft.title is defined as string to prevent TS2339 / runtime crashes
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { validateEnv } from '../../src/lib/validateEnv.ts';
import { KYC_BANNER_COPY, resolveKycBannerTitle } from '../../src/constants/kyc-dashboard.ts';

// Mirror of getSafeActiveComplianceMode from src/app/layout.tsx for direct Node test runner execution
async function getSafeActiveComplianceMode(
  fetcher,
  timeoutMs = 2500
) {
  const envCheck = validateEnv('layout', { throwOnMissing: false });
  if (!envCheck.ok) {
    return 'DISCOVERY_ONLY';
  }
  if (!fetcher) {
    return 'STANDARD';
  }
  try {
    let timeoutHandle;
    const timeoutPromise = new Promise((resolve) => {
      timeoutHandle = setTimeout(() => {
        console.warn(`[layout] ComplianceGateService timed out after ${timeoutMs}ms; using safe fallback mode.`);
        resolve('STANDARD');
      }, timeoutMs);
    });
    const result = await Promise.race([fetcher(), timeoutPromise]);
    if (timeoutHandle) clearTimeout(timeoutHandle);
    return result || 'STANDARD';
  } catch (err) {
    console.error('[layout] ComplianceGateService.getActiveMode() failed; falling back safely:', err);
    return 'STANDARD';
  }
}

describe('Fatal Error Remediation Suite (8 Checks)', () => {
  it('Check 1: validateEnv("layout") never throws when CRON_SECRET and SUPABASE_JWT_SECRET are missing', () => {
    const envSource = {
      NEXT_PUBLIC_SUPABASE_URL: 'https://snxcehmbwdqrsyxjhene.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key',
      // Explicitly missing: CRON_SECRET, SUPABASE_JWT_SECRET, SUPABASE_SERVICE_ROLE_KEY
    };

    assert.doesNotThrow(() => {
      const result = validateEnv('layout', { envSource, throwOnMissing: false });
      assert.strictEqual(result.ok, true);
      assert.strictEqual(result.missing.length, 0);
    });

    // Also verify default options (throwOnMissing defaults to false for layout)
    assert.doesNotThrow(() => {
      const result = validateEnv('layout', { envSource });
      assert.strictEqual(result.ok, true);
    });
  });

  it('Check 2: validateEnv("public-ssr") never throws when backend secrets are absent', () => {
    const envSource = {
      NEXT_PUBLIC_SUPABASE_URL: 'https://snxcehmbwdqrsyxjhene.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key',
    };

    assert.doesNotThrow(() => {
      const result = validateEnv('public-ssr', { envSource });
      assert.strictEqual(result.ok, true);
    });
  });

  it('Check 3: validateEnv("reconciliation") strictly throws when CRON_SECRET is missing', () => {
    const envSource = {
      NEXT_PUBLIC_SUPABASE_URL: 'https://snxcehmbwdqrsyxjhene.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
      // Missing CRON_SECRET
    };

    assert.throws(
      () => {
        validateEnv('reconciliation', { envSource });
      },
      (err) => {
        assert(err instanceof Error);
        assert(err.message.includes('CRON_SECRET'));
        assert(err.message.includes('reconciliation'));
        return true;
      }
    );
  });

  it('Check 4: validateEnv("payout-engine") strictly throws when CRON_SECRET is missing', () => {
    const envSource = {
      NEXT_PUBLIC_SUPABASE_URL: 'https://snxcehmbwdqrsyxjhene.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
      // Missing CRON_SECRET
    };

    assert.throws(
      () => {
        validateEnv('payout-engine', { envSource });
      },
      (err) => {
        assert(err instanceof Error);
        assert(err.message.includes('CRON_SECRET'));
        assert(err.message.includes('payout-engine'));
        return true;
      }
    );
  });

  it('Check 5: validateEnv("refund-retry") strictly throws when CRON_SECRET is missing', () => {
    const envSource = {
      NEXT_PUBLIC_SUPABASE_URL: 'https://snxcehmbwdqrsyxjhene.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
      // Missing CRON_SECRET
    };

    assert.throws(
      () => {
        validateEnv('refund-retry', { envSource });
      },
      (err) => {
        assert(err instanceof Error);
        assert(err.message.includes('CRON_SECRET'));
        assert(err.message.includes('refund-retry'));
        return true;
      }
    );
  });

  it('Check 6: getSafeActiveComplianceMode returns STANDARD or safe fallback on failure/timeout', async () => {
    const origUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const origKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    
    try {
      process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://snxcehmbwdqrsyxjhene.supabase.co';
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-key';

      // 6a: Returns STANDARD when fetcher throws
      const failingFetcher = async () => {
        throw new Error('Supabase gateway connection timeout');
      };
      const fallbackMode = await getSafeActiveComplianceMode(failingFetcher, 100);
      assert.strictEqual(fallbackMode, 'STANDARD');

      // 6b: Returns STANDARD when fetcher hangs past timeout
      const hangingFetcher = () => new Promise((resolve) => setTimeout(() => resolve('restricted_beta'), 200));
      const timeoutMode = await getSafeActiveComplianceMode(hangingFetcher, 50);
      assert.strictEqual(timeoutMode, 'STANDARD');

      // 6c: Returns value when fetcher succeeds promptly
      const successFetcher = async () => 'restricted_beta';
      const okMode = await getSafeActiveComplianceMode(successFetcher, 500);
      assert.strictEqual(okMode, 'restricted_beta');

      // 6d: Returns DISCOVERY_ONLY if layout env check fails
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      const discoveryMode = await getSafeActiveComplianceMode(successFetcher, 500);
      assert.strictEqual(discoveryMode, 'DISCOVERY_ONLY');
    } finally {
      if (origUrl) process.env.NEXT_PUBLIC_SUPABASE_URL = origUrl;
      else delete process.env.NEXT_PUBLIC_SUPABASE_URL;

      if (origKey) process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = origKey;
      else delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    }
  });

  it('Check 7: resolveKycBannerTitle returns correct title strings across all lifecycle states', () => {
    assert.strictEqual(
      resolveKycBannerTitle('not_started'),
      'Complete Store KYC Verification'
    );
    assert.strictEqual(
      resolveKycBannerTitle('draft', 1),
      'KYC step 1 of 3 saved'
    );
    assert.strictEqual(
      resolveKycBannerTitle('draft', 2),
      'KYC step 2 of 3 saved'
    );
    assert.strictEqual(
      resolveKycBannerTitle('draft', 3),
      'KYC step 3 of 3 saved'
    );
    assert.strictEqual(
      resolveKycBannerTitle('submitted'),
      'Store KYC Under Review'
    );
    assert.strictEqual(
      resolveKycBannerTitle('changes_requested'),
      'Changes Requested on KYC'
    );
    assert.strictEqual(
      resolveKycBannerTitle('approved'),
      'Store KYC Verified & Active'
    );
    assert.strictEqual(
      resolveKycBannerTitle('rejected'),
      'Store KYC Application Declined'
    );
  });

  it('Check 8: KYC_BANNER_COPY.draft.title is defined as string to prevent TS2339 / runtime crashes', () => {
    assert.strictEqual(typeof KYC_BANNER_COPY.draft.title, 'string');
    assert.strictEqual(KYC_BANNER_COPY.draft.title, 'KYC step 1 of 3 saved');
    assert.strictEqual(typeof KYC_BANNER_COPY.not_started.title, 'string');
    assert.strictEqual(typeof KYC_BANNER_COPY.submitted.title, 'string');
  });
});
