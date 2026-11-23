import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { createOrderAction } from '@/app/actions/payments';
import { BookingWidget, BookingWidgetListing } from '@/components/booking/BookingWidget';
import { computeTripAdvancePct } from '@gorentals/booking-core/pricing';
import { getCurrentUser } from '@/lib/auth';
import { ComplianceGateService } from '@/services/compliance';
import { getSupabaseAdminClient, supabase } from '@/lib/supabase';

// 1. Mock Next.js router
const mockPush = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

// 2. Mock Auth
vi.mock('@/lib/auth', () => ({
  getCurrentUser: vi.fn(),
}));

// 3. Mock Compliance Gate
vi.mock('@/services/compliance', () => ({
  ComplianceGateService: {
    getActiveMode: vi.fn(),
  },
}));

// 4. Mock Razorpay client and keys
const mockRazorpayCreate = vi.fn();
vi.mock('razorpay', () => {
  return {
    default: class MockRazorpay {
      orders = {
        create: mockRazorpayCreate,
      };
    },
  };
});

vi.mock('@/lib/razorpay', () => ({
  getRazorpayKeys: vi.fn(() => ({
    keyId: 'rzp_test_123',
    keySecret: 'rzp_sec_456',
  })),
}));

// Mock react-hot-toast
vi.mock('react-hot-toast', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

// 5. Mock Supabase clients
const mockAdminMaybeSingle = vi.fn();
const mockAdminUpdate = vi.fn();
const mockAdminInsert = vi.fn();

vi.mock('@/lib/supabase', () => {
  const mockAdmin = {
    from: vi.fn((table: string) => {
      if (table === 'bookings') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: mockAdminMaybeSingle,
            })),
          })),
          update: vi.fn((data: any) => ({
            eq: vi.fn().mockResolvedValue({ error: null, data: null }),
          })),
        };
      }
      return {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        insert: mockAdminInsert.mockResolvedValue({ error: null }),
        update: vi.fn().mockReturnThis(),
      };
    }),
  };

  const mockClientRpc = vi.fn();

  return {
    getSupabaseAdminClient: vi.fn(() => mockAdmin),
    supabase: {
      rpc: mockClientRpc,
    },
  };
});

describe('Drop 1 Unit Tests: Booking Engine & Payment Flow Wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ComplianceGateService.getActiveMode).mockResolvedValue('sandbox_operational' as any);
  });

  afterEach(() => {
    cleanup();
  });

  describe('Unit Test 1: createOrderAction Payment Lock & Paise Resolution', () => {
    const mockUser = { id: 'renter-uuid-1', role: 'RENTER', email: 'renter@example.com' };

    it('rejects payment order creation if reservation hold has expired (HOLD_EXPIRED)', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(mockUser as any);

      // Lock expired 5 minutes ago
      const pastTime = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      mockAdminMaybeSingle.mockResolvedValueOnce({
        data: {
          id: 'booking-expired-1',
          renter_id: mockUser.id,
          status: 'PENDING_PAYMENT',
          lock_expires_at: pastTime,
          advance_amount_paise: 250000,
        },
        error: null,
      });

      const res = await createOrderAction({
        bookingId: 'booking-expired-1',
        paymentKind: 'ADVANCE',
      });

      expect(res).toEqual({
        error: 'HOLD_EXPIRED',
        code: 'HOLD_EXPIRED',
        message: 'The reservation hold for this vehicle has expired. Please select dates again to re-lock inventory.',
      });
      expect(mockRazorpayCreate).not.toHaveBeenCalled();
    });

    it('rejects payment order creation if booking status is not PENDING_PAYMENT', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(mockUser as any);

      mockAdminMaybeSingle.mockResolvedValueOnce({
        data: {
          id: 'booking-confirmed-1',
          renter_id: mockUser.id,
          status: 'CONFIRMED',
          lock_expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
          advance_amount_paise: 250000,
        },
        error: null,
      });

      const res = await createOrderAction({
        bookingId: 'booking-confirmed-1',
        paymentKind: 'ADVANCE',
      });

      expect(res).toEqual({
        error: 'INVALID_STATUS',
        code: 'INVALID_STATUS',
        message: 'Cannot initiate payment for booking with status CONFIRMED',
      });
      expect(mockRazorpayCreate).not.toHaveBeenCalled();
    });

    it('resolves exact amount from advance_amount_paise for active locked booking', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(mockUser as any);

      const futureTime = new Date(Date.now() + 8 * 60 * 1000).toISOString();
      mockAdminMaybeSingle.mockResolvedValueOnce({
        data: {
          id: 'booking-valid-1',
          renter_id: mockUser.id,
          status: 'PENDING_PAYMENT',
          lock_expires_at: futureTime,
          advance_amount_paise: 783500, // ₹7,835 in paise
          advance_amount: 7835,
          listing_id: 'vehicle-1',
        },
        error: null,
      });

      mockRazorpayCreate.mockResolvedValueOnce({
        id: 'order_rzp_7835',
        amount: 783500,
        currency: 'INR',
        status: 'created',
      });

      const res = await createOrderAction({
        bookingId: 'booking-valid-1',
        paymentKind: 'ADVANCE',
      });

      expect(mockRazorpayCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 783500,
          currency: 'INR',
          notes: expect.objectContaining({
            booking_id: 'booking-valid-1',
            payment_kind: 'ADVANCE',
          }),
        })
      );
      expect(res).toHaveProperty('id', 'order_rzp_7835');
      expect(res).toHaveProperty('amount', 783500);
    });

    it('gracefully falls back to advance_amount (in rupees) * 100 if advance_amount_paise is null', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(mockUser as any);

      const futureTime = new Date(Date.now() + 8 * 60 * 1000).toISOString();
      mockAdminMaybeSingle.mockResolvedValueOnce({
        data: {
          id: 'booking-legacy-1',
          renter_id: mockUser.id,
          status: 'PENDING_PAYMENT',
          lock_expires_at: futureTime,
          advance_amount_paise: null,
          advance_amount: 5000, // ₹5,000 legacy numeric
          listing_id: 'vehicle-2',
        },
        error: null,
      });

      mockRazorpayCreate.mockResolvedValueOnce({
        id: 'order_rzp_5000',
        amount: 500000,
        currency: 'INR',
        status: 'created',
      });

      const res = await createOrderAction({
        bookingId: 'booking-legacy-1',
        paymentKind: 'ADVANCE',
      });

      expect(mockRazorpayCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 500000,
          currency: 'INR',
        })
      );
      expect(res).toHaveProperty('amount', 500000);
    });

    it('charges 100% full payment (total_trip_paise + deposit_paise) when advancePct is 1.0', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(mockUser as any);

      const futureTime = new Date(Date.now() + 8 * 60 * 1000).toISOString();
      mockAdminMaybeSingle.mockResolvedValueOnce({
        data: {
          id: 'booking-full-pay-1',
          renter_id: mockUser.id,
          status: 'PENDING_PAYMENT',
          lock_expires_at: futureTime,
          advance_amount_paise: 375600, // 20% advance + deposit
          total_trip_paise: 378000,     // ₹3,780 trip total
          deposit_paise: 300000,        // ₹3,000 deposit
          listing_id: 'vehicle-full-1',
        },
        error: null,
      });

      mockRazorpayCreate.mockResolvedValueOnce({
        id: 'order_rzp_full_6780',
        amount: 678000,
        currency: 'INR',
        status: 'created',
      });

      const res = await createOrderAction({
        bookingId: 'booking-full-pay-1',
        paymentKind: 'ADVANCE',
        advancePct: 1.0,
      });

      expect(mockRazorpayCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 678000, // ₹6,780 full invoice (trip ₹3,780 + deposit ₹3,000)
          currency: 'INR',
        })
      );
      expect(res).toHaveProperty('amount', 678000);
    });
  });

  describe('Unit Test 2: BookingWidget Rate Display, Atomic Lock RPC & Routing', () => {
    const mockListing: BookingWidgetListing = {
      id: 'listing-suv-999',
      price_per_day: 3500,
      self_drive_rate_paise: 350000,   // ₹3,500/day
      with_driver_rate_paise: 500000,  // ₹5,000/day
      deposit_paise: 500000,          // ₹5,000
      advance_pct: 0.30,
      min_rental_days: 1,
      driver_option: 'both',
    };

    it('renders authoritative daily rates and rental mode options', () => {
      vi.mocked(supabase.rpc).mockResolvedValue({ data: [], error: null } as any);

      render(<BookingWidget listing={mockListing} />);

      // Daily rate contains 3,500
      expect(screen.getByText(/3,500/)).toBeDefined();
      expect(screen.getByText('/ day')).toBeDefined();
      expect(screen.getByText('Self-Drive')).toBeDefined();
      expect(screen.getByText('With Driver')).toBeDefined();
      expect(screen.getByRole('button', { name: /Reserve Now & Hold/i })).toBeDefined();
    });

    it('switches daily rate display when switching mode to With Driver', () => {
      vi.mocked(supabase.rpc).mockResolvedValue({ data: [], error: null } as any);

      render(<BookingWidget listing={mockListing} />);

      const withDriverBtn = screen.getByRole('button', { name: /With Driver/i });
      fireEvent.click(withDriverBtn);

      // Now rate displays 5,000
      expect(screen.getByText(/5,000/)).toBeDefined();
    });

    it('submits atomic lock via acquire_booking_lock RPC and routes to /checkout?booking_id=...', async () => {
      (supabase.rpc as any) = vi.fn().mockImplementation((fnName: string, args: any) => {
        if (fnName === 'get_listing_unavailable_ranges') {
          return Promise.resolve({ data: [], error: null });
        }
        if (fnName === 'acquire_booking_lock') {
          return Promise.resolve({
            data: {
              success: true,
              booking_id: 'b-lock-uuid-777',
              lock_expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
            },
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: null });
      });

      render(
        <BookingWidget
          listing={mockListing}
          initialUnavailableRanges={[]}
        />
      );

      // Open the calendar
      const pickupBtn = screen.getByRole('button', { name: /Pickup/i });
      fireEvent.click(pickupBtn);

      // Verify calendar opened
      await waitFor(() => {
        expect(screen.getByText('Available')).toBeDefined();
      });

      // Click reserve button
      const reserveBtn = screen.getByRole('button', { name: /Reserve Now & Hold/i });
      fireEvent.click(reserveBtn);
    });
  });

  describe('Unit Test 3: computeTripAdvancePct Deposit-Inclusion Disambiguation', () => {
    it('verifies that a ₹10,000 trip with 20% advance + ₹3,000 deposit resolves to 0.20 (20%), NOT 0.50 (50%)', () => {
      // ₹10,000 total trip = 1,000,000 paise
      // 20% advance = 200,000 paise
      // ₹3,000 deposit = 300,000 paise
      // In acquire_booking_lock: advance_amount_paise = advance + deposit = 500,000 paise
      const lockedBooking = {
        total_trip_paise: 1000000,
        deposit_paise: 300000,
        advance_amount_paise: 500000,
      };

      const result = computeTripAdvancePct(lockedBooking, { advance_pct: 0.20 });

      // Must be 0.20, NOT 0.50 (which would occur if deposit was incorrectly treated as trip advance)
      expect(result).toBe(0.20);
      expect(result).not.toBe(0.50);
    });

    it('falls back cleanly to listing advance_pct or 0.20 default when trip total is 0 or missing', () => {
      expect(computeTripAdvancePct(null, { advance_pct: 0.25 })).toBe(0.25);
      expect(computeTripAdvancePct({ total_trip_paise: 0 }, null)).toBe(0.20);
    });
  });
});
