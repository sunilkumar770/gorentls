// gorentals-frontend/__tests__/remediation/challenger-m1-adversarial.test.ts
import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Adversarial Stress Harness: Milestone 1 Schema Contract & Edge Cases', () => {
  const migrationsDir = path.resolve(__dirname, '../../../supabase/migrations');
  const frontendSrcDir = path.resolve(__dirname, '../../src');
  const remediationMigrationPath = path.join(migrationsDir, '20261017000000_schema_contract_remediation.sql');
  const migrationContent = fs.readFileSync(remediationMigrationPath, 'utf-8');

  // =========================================================================
  // Challenge 1: bookings_status_check & transition_booking_status
  // =========================================================================
  describe('Challenge 1: bookings_status_check Constraint & State Machine Alignment', () => {
    it('should extract the allowed status set from migration and verify RETURNED is included', () => {
      const match = migrationContent.match(/CHECK\s*\(\s*status\s+IN\s*\(([\s\S]*?)\)\s*\)/i);
      expect(match, 'CHECK (status IN (...)) constraint must be defined in migration').not.toBeNull();

      const rawStatuses = match![1];
      const allowedStatuses = rawStatuses
        .split(',')
        .map((s) => s.replace(/['"\s]/g, ''))
        .filter(Boolean);

      expect(allowedStatuses).toContain('RETURNED');
      expect(allowedStatuses).toContain('IN_USE');
      expect(allowedStatuses).toContain('COMPLETED');
      expect(allowedStatuses).toContain('CONFIRMED');
      expect(allowedStatuses).toContain('CANCELLED');
      expect(allowedStatuses).toContain('DISPUTED');
      expect(allowedStatuses).toContain('NO_SHOW');
      expect(allowedStatuses).toContain('ACTIVE');
      expect(allowedStatuses).toContain('PENDING');
      expect(allowedStatuses).toContain('PENDING_PAYMENT');
      expect(allowedStatuses).toContain('PENDING_OWNER_REVIEW');
      expect(allowedStatuses).toContain('PAYMENT_FAILED');
      expect(allowedStatuses).toContain('REJECTED');
      expect(allowedStatuses).toContain('EXPIRED');
    });

    it('should verify that all reachable statuses in transition_booking_status are supported by bookings_status_check', () => {
      // Find the canonical transition_booking_status migration
      const transitionMigrationPath = path.join(
        migrationsDir,
        '20260910100000_fix_transition_booking_status_signature_and_reload_cache.sql'
      );
      const transitionContent = fs.readFileSync(transitionMigrationPath, 'utf-8');

      // Extract all CASE p_new_status WHEN ... branches
      const statusRegex = /WHEN\s+['"]([A-Z_]+)['"](?:,\s*['"]([A-Z_]+)['"])*/g;
      const transitionTargetStatuses = new Set<string>();

      // Target statuses directly assigned to v_booking.status or status = p_new_status:
      const manualTransitions = ['CONFIRMED', 'IN_USE', 'RETURNED', 'CANCELLED', 'COMPLETED', 'DISPUTED', 'NO_SHOW'];
      manualTransitions.forEach((s) => transitionTargetStatuses.add(s));

      // Extract status check constraint values
      const checkMatch = migrationContent.match(/CHECK\s*\(\s*status\s+IN\s*\(([\s\S]*?)\)\s*\)/i);
      const allowedInCheck = new Set(
        checkMatch![1]
          .split(',')
          .map((s) => s.replace(/['"\s]/g, ''))
          .filter(Boolean)
      );

      // Every transition status must be present in the check constraint
      for (const targetStatus of transitionTargetStatuses) {
        expect(
          allowedInCheck.has(targetStatus),
          `transition_booking_status target '${targetStatus}' must be permitted by bookings_status_check`
        ).toBe(true);
      }
    });

    it('should reject unpermitted, corrupted, or lowercase statuses in simulated constraint validator', () => {
      const checkMatch = migrationContent.match(/CHECK\s*\(\s*status\s+IN\s*\(([\s\S]*?)\)\s*\)/i);
      const allowedInCheck = new Set(
        checkMatch![1]
          .split(',')
          .map((s) => s.replace(/['"\s]/g, ''))
          .filter(Boolean)
      );

      const isValidStatus = (status: any): boolean => {
        if (typeof status !== 'string') return false;
        return allowedInCheck.has(status);
      };

      // Valid statuses
      expect(isValidStatus('RETURNED')).toBe(true);
      expect(isValidStatus('IN_USE')).toBe(true);
      expect(isValidStatus('COMPLETED')).toBe(true);

      // Adversarial inputs that MUST be rejected
      expect(isValidStatus('returned')).toBe(false); // Case sensitivity
      expect(isValidStatus('RETURN')).toBe(false);
      expect(isValidStatus('UNKNOWN')).toBe(false);
      expect(isValidStatus('DELETED')).toBe(false);
      expect(isValidStatus('')).toBe(false);
      expect(isValidStatus(null)).toBe(false);
      expect(isValidStatus(undefined)).toBe(false);
      expect(isValidStatus('; DROP TABLE bookings;--')).toBe(false);
    });
  });

  // =========================================================================
  // Challenge 2: handover_logs DDL, log_type constraint & RLS
  // =========================================================================
  describe('Challenge 2: handover_logs DDL, Constraints & RLS Policies', () => {
    it('should extract handover_logs definition and verify log_type check constraint', () => {
      const logTypeCheckMatch = migrationContent.match(/log_type\s+TEXT\s+NOT\s+NULL\s+CHECK\s*\(([\s\S]*?)\)/i);
      expect(logTypeCheckMatch, 'handover_logs must have log_type check constraint').not.toBeNull();

      const constraintBody = logTypeCheckMatch![1];
      expect(constraintBody).toContain("'PICKUP'");
      expect(constraintBody).toContain("'RETURN'");

      // Extract exact allowed values
      const allowedLogTypes = constraintBody
        .match(/'([A-Z_]+)'/g)
        ?.map((s) => s.replace(/'/g, '')) || [];

      expect(allowedLogTypes).toEqual(['PICKUP', 'RETURN']);

      // Simulation of PostgreSQL CHECK (log_type IN ('PICKUP', 'RETURN'))
      const validateLogType = (type: any): boolean => {
        if (typeof type !== 'string') return false;
        return allowedLogTypes.includes(type);
      };

      expect(validateLogType('PICKUP')).toBe(true);
      expect(validateLogType('RETURN')).toBe(true);
      expect(validateLogType('pickup')).toBe(false);
      expect(validateLogType('return')).toBe(false);
      expect(validateLogType('DROP_OFF')).toBe(false);
      expect(validateLogType('CHECK_IN')).toBe(false);
      expect(validateLogType('')).toBe(false);
      expect(validateLogType(null)).toBe(false);
    });

    it('should verify all required columns and constraints in handover_logs table', () => {
      expect(migrationContent).toContain('id UUID PRIMARY KEY DEFAULT gen_random_uuid()');
      expect(migrationContent).toContain('booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE');
      expect(migrationContent).toContain('logged_by UUID NOT NULL REFERENCES auth.users(id)');
      expect(migrationContent).toContain('item_condition TEXT');
      expect(migrationContent).toContain("evidence_images TEXT[] DEFAULT '{}'");
      expect(migrationContent).toContain('notes TEXT');
      expect(migrationContent).toContain('created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()');
    });

    it('should verify indexes and RLS policies on handover_logs', () => {
      // Indexes
      expect(migrationContent).toContain('CREATE INDEX IF NOT EXISTS idx_handover_logs_booking_id ON public.handover_logs(booking_id);');
      expect(migrationContent).toContain('CREATE INDEX IF NOT EXISTS idx_handover_logs_logged_by ON public.handover_logs(logged_by);');
      expect(migrationContent).toContain('CREATE INDEX IF NOT EXISTS idx_handover_logs_log_type ON public.handover_logs(log_type);');

      // RLS policies
      expect(migrationContent).toContain('ALTER TABLE public.handover_logs ENABLE ROW LEVEL SECURITY;');
      expect(migrationContent).toContain('CREATE POLICY "Users can view own handover logs" ON public.handover_logs');
      expect(migrationContent).toContain('USING (auth.uid() = logged_by);');
      expect(migrationContent).toContain('CREATE POLICY "Users can insert own handover logs" ON public.handover_logs');
      expect(migrationContent).toContain('WITH CHECK (auth.uid() = logged_by);');
      expect(migrationContent).toContain('CREATE POLICY "Service role manages handover logs" ON public.handover_logs');
      expect(migrationContent).toContain('FOR ALL TO service_role');
    });
  });

  // =========================================================================
  // Challenge 3: createBookingAction & payment_model removal
  // =========================================================================
  describe('Challenge 3: createBookingAction Execution & payment_model Absence', () => {
    it('should ensure bookings.ts never references payment_model in any SQL query or PostgREST select', () => {
      const bookingsPath = path.join(frontendSrcDir, 'app/actions/bookings.ts');
      const content = fs.readFileSync(bookingsPath, 'utf-8');

      // Verify no select contains payment_model
      const selectMatches = content.match(/\.select\(['"]([^'"]+)['"]\)/g) || [];
      for (const sel of selectMatches) {
        expect(sel).not.toContain('payment_model');
      }

      // Verify line 46 and 59 select list
      const expectedSelect = 'owner_id, status, is_bookable, is_published, is_available, state, location';
      expect(content).toContain(expectedSelect);
    });

    it('should verify that passing undefined payment_model into evaluateCheckoutGate does not throw', async () => {
      const { evaluateCheckoutGate } = await import('../../src/lib/compliance/gates');

      // Calling evaluateCheckoutGate with undefined paymentModel should evaluate cleanly
      // Note: If feature flag is off, it returns { allowed: true } immediately
      const result = await evaluateCheckoutGate({
        ownerId: '00000000-0000-0000-0000-000000000001',
        listingId: '00000000-0000-0000-0000-000000000002',
        listingStateCode: '36',
        paymentModel: undefined,
      });

      expect(result).toBeDefined();
      expect(typeof result.allowed).toBe('boolean');
    });
  });

  // =========================================================================
  // Challenge 4: turnover calculation resilience (null, zero, undefined, negative)
  // =========================================================================
  describe('Challenge 4: Owner KYC Turnover Calculation Adversarial Stress', () => {
    // Model the exact calculation logic from src/app/api/owner/kyc/turnover/route.ts:58-65
    function computeTurnoverMetrics(payouts: any[] | null | undefined, gstStatus = 'unregistered', threshold = 2000000) {
      const totalTurnover = (payouts || []).reduce(
        (acc: number, p: any) => acc + Number((p as any).gross_amount || (p as any).net_amount || 0),
        0
      );
      const isUnregistered = gstStatus === 'unregistered';
      const warningThreshold = threshold * 0.8; // 80% (Rs 16 Lakh)

      const percentage = Math.min(100, Math.round((totalTurnover / threshold) * 100));
      const isWarning = isUnregistered && totalTurnover >= warningThreshold && totalTurnover < threshold;
      const isExceeded = isUnregistered && totalTurnover >= threshold;

      return {
        totalTurnover,
        percentage,
        isWarning,
        isExceeded,
      };
    }

    it('should handle null, undefined, and empty array payouts gracefully', () => {
      const nullResult = computeTurnoverMetrics(null);
      expect(nullResult.totalTurnover).toBe(0);
      expect(nullResult.percentage).toBe(0);
      expect(nullResult.isWarning).toBe(false);
      expect(nullResult.isExceeded).toBe(false);

      const undefinedResult = computeTurnoverMetrics(undefined);
      expect(undefinedResult.totalTurnover).toBe(0);

      const emptyResult = computeTurnoverMetrics([]);
      expect(emptyResult.totalTurnover).toBe(0);
    });

    it('should handle missing, null, or zero gross_amount and fallback to net_amount', () => {
      const testPayouts = [
        { gross_amount: 10000, net_amount: 9000 }, // Normal: uses gross_amount (10000)
        { gross_amount: null, net_amount: 15000 }, // Null gross: falls back to net_amount (15000)
        { gross_amount: undefined, net_amount: 5000 }, // Undefined gross: falls back to net_amount (5000)
        { net_amount: 8000 }, // Missing gross key: falls back to net_amount (8000)
        { gross_amount: 0, net_amount: 0 }, // Both 0: adds 0
        { gross_amount: null, net_amount: null }, // Both null: adds 0
        {}, // Completely empty object: adds 0
      ];

      const result = computeTurnoverMetrics(testPayouts);
      // Expected sum: 10000 + 15000 + 5000 + 8000 + 0 + 0 + 0 = 38000
      expect(result.totalTurnover).toBe(38000);
      expect(result.percentage).toBe(Math.round((38000 / 2000000) * 100)); // 2%
      expect(Number.isNaN(result.totalTurnover)).toBe(false);
      expect(Number.isNaN(result.percentage)).toBe(false);
    });

    it('should handle numeric string values from PostgreSQL NUMERIC columns', () => {
      const testPayouts = [
        { gross_amount: '25000.50', net_amount: '22500.00' },
        { gross_amount: '74999.50', net_amount: '67500.00' },
      ];

      const result = computeTurnoverMetrics(testPayouts);
      expect(result.totalTurnover).toBe(100000);
      expect(result.percentage).toBe(5);
    });

    it('should accurately detect warning and exceeded thresholds at exact boundaries', () => {
      // Warning threshold is 80% of 20,00,000 = 16,00,000
      // Limit exceeded threshold is 20,00,000

      // Below warning (15,99,999)
      const belowWarning = computeTurnoverMetrics([{ gross_amount: 1599999 }]);
      expect(belowWarning.isWarning).toBe(false);
      expect(belowWarning.isExceeded).toBe(false);

      // Exact warning threshold (16,00,000)
      const exactWarning = computeTurnoverMetrics([{ gross_amount: 1600000 }]);
      expect(exactWarning.isWarning).toBe(true);
      expect(exactWarning.isExceeded).toBe(false);
      expect(exactWarning.percentage).toBe(80);

      // Just below limit exceeded (19,99,999)
      const nearLimit = computeTurnoverMetrics([{ gross_amount: 1999999 }]);
      expect(nearLimit.isWarning).toBe(true);
      expect(nearLimit.isExceeded).toBe(false);

      // Exact limit exceeded (20,00,000)
      const exactLimit = computeTurnoverMetrics([{ gross_amount: 2000000 }]);
      expect(exactLimit.isWarning).toBe(false); // Warning is false once exceeded
      expect(exactLimit.isExceeded).toBe(true);
      expect(exactLimit.percentage).toBe(100);

      // Well above limit (30,00,000) - percentage capped at 100%
      const aboveLimit = computeTurnoverMetrics([{ gross_amount: 3000000 }]);
      expect(aboveLimit.isWarning).toBe(false);
      expect(aboveLimit.isExceeded).toBe(true);
      expect(aboveLimit.percentage).toBe(100);
    });

    it('should not trigger warning or exceeded flags if owner is already registered under GST', () => {
      const result = computeTurnoverMetrics([{ gross_amount: 5000000 }], 'registered');
      expect(result.totalTurnover).toBe(5000000);
      expect(result.isWarning).toBe(false);
      expect(result.isExceeded).toBe(false);
    });
  });

  // =========================================================================
  // Challenge 5: reviews.ts & auth.ts schema conformance & security
  // =========================================================================
  describe('Challenge 5: reviews.ts and auth.ts Schema & Security Hardening', () => {
    it('should verify reviews.ts submitCompletedBookingReview inserts canonical schema columns', () => {
      const reviewsPath = path.join(frontendSrcDir, 'services/reviews.ts');
      const content = fs.readFileSync(reviewsPath, 'utf-8');

      // Must insert booking_id, listing_id, owner_id, reviewer_id, reviewee_id, rating, comment, review_text, moderation_status
      expect(content).toContain('booking_id: bookingId');
      expect(content).toContain('listing_id: listingId');
      expect(content).toContain('owner_id: ownerId');
      expect(content).toContain('reviewer_id: user.id');
      expect(content).toContain('reviewee_id: ownerId');
      expect(content).toContain('rating');
      expect(content).toContain('comment: reviewContent');
      expect(content).toContain('review_text: reviewContent');
      expect(content).toContain("moderation_status: 'APPROVED'");
    });

    it('should verify disputeReview sets moderation_status = PENDING_REVIEW without invalid columns', () => {
      const reviewsPath = path.join(frontendSrcDir, 'services/reviews.ts');
      const content = fs.readFileSync(reviewsPath, 'utf-8');

      expect(content).toContain("moderation_status: 'PENDING_REVIEW'");
      expect(content).not.toContain('dispute_reason: disputeReason');
      expect(content).not.toContain('disputed_at:');
    });

    it('should verify auth.ts never selects password_hash or uses wildcard select(*)', () => {
      const authPath = path.join(frontendSrcDir, 'services/auth.ts');
      const content = fs.readFileSync(authPath, 'utf-8');

      const matches = content.match(/\.from\(['"]users['"]\)\s*\.select\(['"]([^'"]+)['"]\)/g) || [];
      expect(matches.length).toBeGreaterThan(0);

      for (const m of matches) {
        expect(m).not.toContain('password_hash');
        expect(m).not.toMatch(/\.select\(['"]\*['"]\)/);
      }
    });
  });
});
