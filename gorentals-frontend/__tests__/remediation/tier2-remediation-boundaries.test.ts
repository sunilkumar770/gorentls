// gorentals-frontend/__tests__/remediation/tier2-remediation-boundaries.test.ts
import { describe, it, expect } from 'vitest';
import { calcRentalQuote, PRICING_CONFIG } from '@/lib/pricing';

describe('Tier 2: Boundary & Corner Cases (R1–R4 Remediation)', () => {
  // ─── T2-1: Empty & Whitespace Descriptions in Dispute & Feedback Forms ───
  describe('T2-1: Dispute description boundary validation', () => {
    function validateDisputeDescription(description: unknown): { valid: boolean; error?: string; trimmed?: string } {
      if (typeof description !== 'string') {
        return { valid: false, error: 'Dispute description must be text' };
      }
      const trimmed = description.trim();
      if (trimmed.length === 0) {
        return { valid: false, error: 'Please describe the issue or damage in detail to submit a dispute.' };
      }
      if (trimmed.length < 10) {
        return { valid: false, error: 'Please provide at least 10 characters explaining the dispute claim.' };
      }
      if (trimmed.length > 5000) {
        return { valid: false, error: 'Description exceeds maximum allowed length of 5000 characters.' };
      }
      return { valid: true, trimmed };
    }

    it('should reject empty description string', () => {
      const result = validateDisputeDescription('');
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Please describe the issue');
    });

    it('should reject whitespace-only descriptions (spaces, tabs, newlines)', () => {
      const whitespaceInputs = ['   ', '\t\t', '\n\r\n', '   \t  \n  '];
      for (const input of whitespaceInputs) {
        const result = validateDisputeDescription(input);
        expect(result.valid, `Whitespace input "${JSON.stringify(input)}" must be rejected`).toBe(false);
      }
    });

    it('should reject descriptions under minimum character length threshold', () => {
      const shortResult = validateDisputeDescription('Broken');
      expect(shortResult.valid).toBe(false);
      expect(shortResult.error).toContain('at least 10 characters');
    });

    it('should accept valid detailed descriptions and trim excess surrounding whitespace', () => {
      const validResult = validateDisputeDescription('   Camera sensor has severe scratches upon return from customer.   ');
      expect(validResult.valid).toBe(true);
      expect(validResult.trimmed).toBe('Camera sensor has severe scratches upon return from customer.');
    });

    it('should reject descriptions exceeding maximum 5000 character boundary', () => {
      const oversizedText = 'A'.repeat(5001);
      const result = validateDisputeDescription(oversizedText);
      expect(result.valid).toBe(false);
      expect(result.error).toContain('exceeds maximum allowed length');
    });
  });

  // ─── T2-2: Zero Days, Negative Durations & Date Inversions ───
  describe('T2-2: Zero days, negative durations and date range calculations', () => {
    function calculateRentalDays(start: string, end: string): number {
      if (!start || !end) return 0;
      const startTime = new Date(start).getTime();
      const endTime = new Date(end).getTime();
      if (isNaN(startTime) || isNaN(endTime)) return 0;
      if (endTime <= startTime) return 0;
      return Math.ceil((endTime - startTime) / (1000 * 60 * 60 * 24));
    }

    it('should compute 0 days when start or end date is empty', () => {
      expect(calculateRentalDays('', '2026-11-05')).toBe(0);
      expect(calculateRentalDays('2026-11-01', '')).toBe(0);
      expect(calculateRentalDays('', '')).toBe(0);
    });

    it('should compute 0 days when end date is identical to start date', () => {
      expect(calculateRentalDays('2026-11-01', '2026-11-01')).toBe(0);
    });

    it('should return 0 days and prevent negative durations when end date precedes start date', () => {
      expect(calculateRentalDays('2026-11-05', '2026-11-01')).toBe(0);
      expect(calculateRentalDays('2026-12-31', '2026-01-01')).toBe(0);
    });

    it('should accurately calculate positive multi-day durations across month boundaries', () => {
      // 2026 is not a leap year: Feb 28 days
      expect(calculateRentalDays('2026-02-27', '2026-03-02')).toBe(3);
      // Standard 7 day rental
      expect(calculateRentalDays('2026-10-01', '2026-10-08')).toBe(7);
    });

    it('should verify calcRentalQuote handles zero days without producing NaN or negative fees', () => {
      const quote = calcRentalQuote(1500, 0, 5000);
      expect(quote.base).toBe(0);
      expect(quote.platformFee).toBe(0);
      expect(Number.isNaN(quote.total)).toBe(false);
      expect(quote.total).toBeGreaterThanOrEqual(0);
    });
  });

  // ─── T2-3: Viewport Dimensions & Safe Area Insets ───
  describe('T2-3: Viewport dimension boundaries & safe-area fallbacks', () => {
    function resolveSafeAreaPadding(insetBottomPx: number, basePaddingPx: number = 16): number {
      // When safe-area-inset-bottom is 0 (desktop or non-home-bar devices), return base padding
      const effectiveInset = Math.max(0, isNaN(insetBottomPx) ? 0 : insetBottomPx);
      return basePaddingPx + effectiveInset;
    }

    it('should handle zero safe area inset on desktop without collapsing inner padding', () => {
      const totalPadding = resolveSafeAreaPadding(0, 16);
      expect(totalPadding).toBe(16);
    });

    it('should add safe area inset on iPhone devices (34px home indicator bar)', () => {
      const totalPadding = resolveSafeAreaPadding(34, 16);
      expect(totalPadding).toBe(50);
    });

    it('should guard against negative or NaN viewport inset readings', () => {
      expect(resolveSafeAreaPadding(-10, 16)).toBe(16);
      expect(resolveSafeAreaPadding(NaN, 16)).toBe(16);
    });

    it('should verify responsive viewport width categories', () => {
      const getBreakpoint = (width: number) => {
        if (width < 640) return 'mobile';
        if (width < 768) return 'sm';
        if (width < 1024) return 'md';
        if (width < 1280) return 'lg';
        return 'xl';
      };

      expect(getBreakpoint(320)).toBe('mobile'); // Smallest mobile (iPhone SE)
      expect(getBreakpoint(375)).toBe('mobile'); // Standard iPhone
      expect(getBreakpoint(768)).toBe('md');     // iPad portrait
      expect(getBreakpoint(1024)).toBe('lg');    // iPad landscape / laptop
      expect(getBreakpoint(2560)).toBe('xl');    // 4K desktop monitor
    });
  });

  // ─── T2-4: Undefined & Null Address Coordinates ───
  describe('T2-4: Undefined, null, and out-of-bounds address coordinates', () => {
    interface Coordinates {
      latitude: number;
      longitude: number;
    }

    function validateIndianCoordinates(coords: unknown): { valid: boolean; error?: string } {
      if (!coords || typeof coords !== 'object') {
        return { valid: false, error: 'Coordinates must be an object' };
      }
      const { latitude, longitude } = coords as Coordinates;

      if (typeof latitude !== 'number' || typeof longitude !== 'number') {
        return { valid: false, error: 'Latitude and longitude must be numeric' };
      }
      if (isNaN(latitude) || isNaN(longitude)) {
        return { valid: false, error: 'Coordinates cannot be NaN' };
      }

      // India Geographic Bounding Box: Lat 6.0° to 38.0° N, Lng 68.0° to 98.0° E
      if (latitude < 6.0 || latitude > 38.0) {
        return { valid: false, error: 'Latitude is outside the Republic of India bounds (6°N to 38°N)' };
      }
      if (longitude < 68.0 || longitude > 98.0) {
        return { valid: false, error: 'Longitude is outside the Republic of India bounds (68°E to 98°E)' };
      }

      return { valid: true };
    }

    it('should reject null and undefined coordinates', () => {
      expect(validateIndianCoordinates(null).valid).toBe(false);
      expect(validateIndianCoordinates(undefined).valid).toBe(false);
    });

    it('should reject NaN or string coordinates', () => {
      expect(validateIndianCoordinates({ latitude: NaN, longitude: 78.4867 }).valid).toBe(false);
      expect(validateIndianCoordinates({ latitude: '17.3850', longitude: 78.4867 }).valid).toBe(false);
    });

    it('should accept valid coordinates across major Indian rental hubs', () => {
      // Hyderabad: 17.3850° N, 78.4867° E
      expect(validateIndianCoordinates({ latitude: 17.3850, longitude: 78.4867 }).valid).toBe(true);
      // Bangalore: 12.9716° N, 77.5946° E
      expect(validateIndianCoordinates({ latitude: 12.9716, longitude: 77.5946 }).valid).toBe(true);
      // Delhi: 28.6139° N, 77.2090° E
      expect(validateIndianCoordinates({ latitude: 28.6139, longitude: 77.2090 }).valid).toBe(true);
      // Mumbai: 19.0760° N, 72.8777° E
      expect(validateIndianCoordinates({ latitude: 19.0760, longitude: 72.8777 }).valid).toBe(true);
    });

    it('should reject coordinates located outside Indian territory', () => {
      // New York (40.7128° N, -74.0060° W)
      expect(validateIndianCoordinates({ latitude: 40.7128, longitude: -74.0060 }).valid).toBe(false);
      // London (51.5074° N, -0.1278° W)
      expect(validateIndianCoordinates({ latitude: 51.5074, longitude: -0.1278 }).valid).toBe(false);
      // Tokyo (35.6762° N, 139.6503° E)
      expect(validateIndianCoordinates({ latitude: 35.6762, longitude: 139.6503 }).valid).toBe(false);
    });
  });

  // ─── T2-5: Financial Boundary Limits & Precision ───
  describe('T2-5: Financial boundary limits & paise precision', () => {
    it('should clamp negative daily rental prices to 0 via safePositive defense', () => {
      const quote = calcRentalQuote(-500, 3, 2000);
      expect(quote.base).toBe(0);
      expect(quote.platformFee).toBe(0);
      expect(quote.total).toBe(2000); // only deposit remains
    });

    it('should clamp negative security deposit amounts to 0 via safePositive defense', () => {
      const quote = calcRentalQuote(1000, 3, -1000);
      expect(quote.deposit).toBe(0);
      expect(quote.base).toBe(3000);
      expect(quote.platformFee).toBe(150); // 5% of 3000
      expect(quote.total).toBe(3150);
    });

    it('should correctly calculate quote for high-value cinema gear (Rs 1,00,000/day)', () => {
      const quote = calcRentalQuote(100000, 5, 250000);
      expect(quote.base).toBe(500000);
      // Platform fee = 5% of 500,000 = 25,000
      expect(quote.platformFee).toBe(25000);
      // GST = 0% in Phase 1 model
      expect(quote.gst).toBe(0);
      // Total = 500,000 + 25,000 + 0 + 250,000 = 775,000
      expect(quote.total).toBe(775000);
    });

    it('should enforce exact 2-decimal-place HALF_UP rounding for paise precision', () => {
      // 999 * 5% = 49.95
      const quote = calcRentalQuote(999, 1, 100);
      expect(quote.platformFee).toBe(49.95);
      expect(quote.total).toBe(1148.95);
      // Verify no floating point overflow like 49.950000000000003
      expect(quote.platformFee.toString().split('.')[1]?.length || 0).toBeLessThanOrEqual(2);
      expect(quote.total.toString().split('.')[1]?.length || 0).toBeLessThanOrEqual(2);
    });
  });
});
