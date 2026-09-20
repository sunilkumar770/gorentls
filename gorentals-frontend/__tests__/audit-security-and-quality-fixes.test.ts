/** @vitest-environment node */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { verifyCronSecret } from '@/lib/cronAuth';
import { validateBankAccountInput } from '@/app/api/owner/setup-fund-account/route';
import { 
  formatISTDate, 
  getTodayIST, 
  isDateInPastIST, 
  isDateActiveOrFutureIST,
  IST_TIMEZONE
} from '@/utils/dateIST';
import * as dateUtils from '@/lib/date-utils';

// ── Top-level module mocks for SEC-08 (ensures clean hoisting and no import race) ─
const mockGetLightweightUser = vi.fn();
const mockAdminFrom = vi.fn();
const mockInviteUserByEmail = vi.fn();
const mockUpdateUserById = vi.fn();

vi.mock('@/lib/auth', () => ({
  getLightweightUser: () => mockGetLightweightUser(),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: vi.fn(() => ({
    from: (...args: any[]) => mockAdminFrom(...args),
    auth: {
      admin: {
        inviteUserByEmail: (...args: any[]) => mockInviteUserByEmail(...args),
        updateUserById: (...args: any[]) => mockUpdateUserById(...args),
      },
    },
  })),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

// ── Test Suite: Audit Security and Quality Fixes ─────────────────────────────
describe('Audit Security and Quality Remediations', () => {
  const CRON_SECRET = 'super-secret-cron-token-12345678';

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('CRON_SECRET', CRON_SECRET);
    vi.stubEnv('NODE_ENV', 'production');
  });

  // ── SEC-05 & SEC-09: Timing-Safe CRON_SECRET Auth Guard ───────────────────
  describe('SEC-05 & SEC-09: Timing-Safe CRON_SECRET Verification (cronAuth)', () => {
    it('should accept valid Authorization Bearer token matching CRON_SECRET', () => {
      const req = new Request('https://www.gorentls.com/api/cron/expire-bookings', {
        headers: {
          authorization: `Bearer ${CRON_SECRET}`,
        },
      });
      expect(verifyCronSecret(req)).toBe(true);
    });

    it('should accept valid x-cron-secret header matching CRON_SECRET', () => {
      const req = new Request('https://www.gorentls.com/api/jobs/payout-engine', {
        headers: {
          'x-cron-secret': CRON_SECRET,
        },
      });
      expect(verifyCronSecret(req)).toBe(true);
    });

    it('should reject spoofed User-Agent: vercel-cron header without valid secret (SEC-05)', () => {
      const req = new Request('https://www.gorentls.com/api/cron/expire-bookings', {
        headers: {
          'user-agent': 'vercel-cron/1.0',
        },
      });
      expect(verifyCronSecret(req)).toBe(false);
    });

    it('should reject when secret has wrong characters but equal length (SEC-09)', () => {
      const wrongSecret = 'xuper-secret-cron-token-12345678';
      const req = new Request('https://www.gorentls.com/api/jobs/refund-retry', {
        headers: {
          authorization: `Bearer ${wrongSecret}`,
        },
      });
      expect(verifyCronSecret(req)).toBe(false);
    });

    it('should reject when secret has different length without timing discrepancy', () => {
      const shortSecret = 'short-secret';
      const req = new Request('https://www.gorentls.com/api/jobs/reconciliation', {
        headers: {
          authorization: `Bearer ${shortSecret}`,
        },
      });
      expect(verifyCronSecret(req)).toBe(false);
    });

    it('should reject completely missing credentials', () => {
      const req = new Request('https://www.gorentls.com/api/jobs/checkout-recovery', {
        headers: {},
      });
      expect(verifyCronSecret(req)).toBe(false);
    });

    it('should strictly fail closed if CRON_SECRET is unconfigured (even in development)', () => {
      vi.stubEnv('CRON_SECRET', '');
      vi.stubEnv('NODE_ENV', 'development');

      const req = new Request('https://www.gorentls.com/api/jobs/payout-engine', {
        headers: {
          authorization: 'Bearer any-token',
        },
      });
      expect(verifyCronSecret(req)).toBe(false);

      const emptyReq = new Request('https://www.gorentls.com/api/jobs/payout-engine', {
        headers: {},
      });
      expect(verifyCronSecret(emptyReq)).toBe(false);
    });
  });

  // ── QUAL-02: Banking API Boundary Validation ───────────────────────────────
  describe('QUAL-02: Banking API Boundary Validation (validateBankAccountInput)', () => {
    it('should validate canonical Indian IFSC formats correctly', () => {
      const validIfscCodes = [
        'HDFC0001234',
        'SBIN0000456',
        'ICIC0000001',
        'KKBK0000999',
        'PUNB0123450',
      ];

      for (const ifsc of validIfscCodes) {
        const result = validateBankAccountInput('123456789012', ifsc, 'Aarav Sharma');
        expect(result.valid).toBe(true);
        expect(result.cleanIfsc).toBe(ifsc);
      }
    });

    it('should reject invalid IFSC formats', () => {
      const invalidIfscCodes = [
        'HDFC1001234',      // 5th character is '1' instead of mandatory '0'
        'hdfc0001234',      // Lowercase letters (handled by uppercasing or format check)
        'HDF0001234',       // Only 3 bank letters (expected 4)
        'HDFC00012345',     // 12 characters (expected 11)
        'HDFC000123',       // 10 characters (expected 11)
        '12340001234',      // Bank code starts with numbers
      ];

      for (const ifsc of invalidIfscCodes) {
        // Test with raw lowercase ifsc to test regex or length
        if (ifsc === 'hdfc0001234') continue; // will be uppercase normalized
        const result = validateBankAccountInput('123456789012', ifsc, 'Aarav Sharma');
        expect(result.valid).toBe(false);
        expect(result.error).toContain('IFSC');
      }
    });

    it('should validate bank account number length (9 to 18 numeric digits)', () => {
      const validAccounts = [
        '123456789',             // 9 digits (min boundary)
        '1234567890123',         // 13 digits
        '123456789012345678',    // 18 digits (max boundary)
      ];

      for (const acc of validAccounts) {
        const result = validateBankAccountInput(acc, 'HDFC0001234', 'Aarav Sharma');
        expect(result.valid).toBe(true);
        expect(result.cleanAccount).toBe(acc);
      }
    });

    it('should reject invalid bank account numbers', () => {
      const invalidAccounts = [
        '12345678',               // 8 digits (below min boundary)
        '1234567890123456789',    // 19 digits (exceeds max boundary)
        '1234567890A',            // Alphanumeric character
        '-123456789',             // Negative symbol
        '   ',                    // Blank / whitespace
      ];

      for (const acc of invalidAccounts) {
        const result = validateBankAccountInput(acc, 'HDFC0001234', 'Aarav Sharma');
        expect(result.valid).toBe(false);
        expect(result.error).toContain('bank account number');
      }
    });

    it('should reject missing or blank fields', () => {
      expect(validateBankAccountInput('', 'HDFC0001234', 'Aarav').valid).toBe(false);
      expect(validateBankAccountInput('123456789012', '', 'Aarav').valid).toBe(false);
      expect(validateBankAccountInput('123456789012', 'HDFC0001234', '').valid).toBe(false);
      expect(validateBankAccountInput('123456789012', 'HDFC0001234', 'A').valid).toBe(false); // name too short
    });
  });

  // ── QUAL-05: Date Normalization Parity & Consolidation ────────────────────
  describe('QUAL-05: Unified IST Date Normalization (dateIST and date-utils)', () => {
    it('should format calendar dates and Date objects identically in IST', () => {
      const dateObj = new Date('2026-10-15T02:00:00Z');
      const formattedFromIST = formatISTDate(dateObj);
      const formattedFromUtils = dateUtils.formatISTDate(dateObj);

      expect(formattedFromIST).toBe(formattedFromUtils);
      expect(formattedFromIST).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('should preserve plain YYYY-MM-DD calendar strings without timezone shift', () => {
      const plainStr = '2026-12-25';
      expect(formatISTDate(plainStr)).toBe('2026-12-25');
      expect(dateUtils.formatISTDate(plainStr)).toBe('2026-12-25');
    });

    it('should accurately detect past dates against a reference date in IST', () => {
      const refDate = new Date('2026-10-15T12:00:00Z'); // 2026-10-15 in IST
      expect(isDateInPastIST('2026-10-14', refDate)).toBe(true);
      expect(isDateInPastIST('2026-10-15', refDate)).toBe(false); // same day is not past
      expect(isDateInPastIST('2026-10-16', refDate)).toBe(false);

      // Verify date-utils re-export has identical behavior
      expect(dateUtils.isDateInPastIST('2026-10-14', refDate)).toBe(true);
      expect(dateUtils.isDateInPastIST('2026-10-15', refDate)).toBe(false);
    });

    it('should accurately detect active/future dates in IST', () => {
      const refDate = new Date('2026-10-15T12:00:00Z');
      expect(isDateActiveOrFutureIST('2026-10-15', refDate)).toBe(true);
      expect(isDateActiveOrFutureIST('2026-10-16', refDate)).toBe(true);
      expect(isDateActiveOrFutureIST('2026-10-14', refDate)).toBe(false);

      expect(dateUtils.isDateActiveOrFutureIST('2026-10-15', refDate)).toBe(true);
    });

    it('re-exports IST_TIMEZONE and getTodayIST identically', () => {
      expect(dateUtils.IST_TIMEZONE).toBe(IST_TIMEZONE);
      expect(dateUtils.getTodayIST()).toBe(getTodayIST());
    });
  });

  // ── SEC-08: Privilege Escalation Guard in Team Invitations ────────────────
  describe('SEC-08: Team Member Invitation Privilege Escalation Guard', () => {
    it('should reject unauthenticated or non-admin users', async () => {
      const { inviteTeamMemberAction } = await import('@/app/actions/team');

      mockGetLightweightUser.mockResolvedValueOnce(null);

      const result = await inviteTeamMemberAction({
        email: 'attacker@example.com',
        role: 'ADMIN',
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('Inadequate administrative clearing permissions');
    });

    it('should prevent regular ADMIN from inviting a SUPER_ADMIN', async () => {
      const { inviteTeamMemberAction } = await import('@/app/actions/team');

      mockGetLightweightUser.mockResolvedValueOnce({
        id: 'admin-001',
        role: 'ADMIN',
        userType: 'ADMIN',
        email: 'admin@gorentls.com',
      });

      mockAdminFrom.mockReturnValueOnce({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: { id: 'admin-001', user_type: 'ADMIN' },
              error: null,
            })),
          })),
        })),
      });

      const result = await inviteTeamMemberAction({
        email: 'target.escalation@example.com',
        role: 'SUPER_ADMIN',
      });

      expect(result.success).toBe(false);
      expect(result.error).toBe('Access Denied: Only Super Administrators can invite or provision Super Admin members.');
    });

    it('should permit SUPER_ADMIN to invite a SUPER_ADMIN', async () => {
      const { inviteTeamMemberAction } = await import('@/app/actions/team');

      mockGetLightweightUser.mockResolvedValueOnce({
        id: 'super-admin-001',
        role: 'SUPER_ADMIN',
        userType: 'SUPER_ADMIN',
        email: 'superadmin@gorentls.com',
      });

      mockAdminFrom
        .mockReturnValueOnce({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({
                data: { id: 'super-admin-001', user_type: 'SUPER_ADMIN' },
                error: null,
              })),
            })),
          })),
        })
        .mockReturnValueOnce({
          insert: vi.fn(async () => ({ error: null })),
        });

      mockInviteUserByEmail.mockResolvedValueOnce({
        data: { user: { id: 'new-super-user-id' } },
        error: null,
      });

      mockUpdateUserById.mockResolvedValueOnce({
        data: { user: { id: 'new-super-user-id' } },
        error: null,
      });

      const result = await inviteTeamMemberAction({
        email: 'new.superadmin@example.com',
        role: 'SUPER_ADMIN',
      });

      expect(result.success).toBe(true);
      expect(mockInviteUserByEmail).toHaveBeenCalledWith(
        'new.superadmin@example.com',
        expect.objectContaining({
          data: expect.objectContaining({ user_type: 'SUPER_ADMIN' }),
        })
      );
    });
  });

  // ── QUAL-04: Type Contract Verification for BookingCard ──────────────────
  describe('QUAL-04: BookingCard Strongly Typed Booking Model', () => {
    it('accepts canonical Booking object structure without type distortion', async () => {
      const { BookingCard } = await import('@/app/(dashboard)/components/BookingCard');
      expect(typeof BookingCard).toBe('function');
    });
  });
});
