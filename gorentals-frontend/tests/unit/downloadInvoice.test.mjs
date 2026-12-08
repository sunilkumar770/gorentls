import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  formatInvoiceBookingData,
  downloadRenterInvoice,
} from '@/utils/downloadInvoice';

describe('downloadInvoice Boundary & Guardrail Unit Tests', () => {
  const validBooking = {
    id: 'BK-TEST-12345',
    renter: { name: 'Test Renter', email: 'renter@test.com' },
    owner: { name: 'Test Owner', storeName: 'Test Store' },
    listing: { title: 'Test Sony Camera', pricePerDay: 1500 },
    totalDays: 2,
    startDate: '2027-01-10',
    endDate: '2027-01-12',
    subtotal: 3000,
    platformFee: 150,
    totalAmount: 3150,
    paymentMethod: 'UPI',
    paidAt: '2026-12-08',
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    global.URL.createObjectURL = vi.fn(() => 'blob:http://localhost/mock-invoice');
    global.URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Null / Undefined Payload Boundary Rejections', () => {
    it('rejects null rawBooking without invoking network', async () => {
      await expect(downloadRenterInvoice(null)).rejects.toThrow(
        'Booking data is required to generate an invoice.'
      );
    });

    it('rejects undefined rawBooking without invoking network', async () => {
      await expect(downloadRenterInvoice(undefined)).rejects.toThrow(
        'Booking data is required to generate an invoice.'
      );
    });
  });

  describe('2. Server React-PDF Stream Guardrails', () => {
    it('rejects blank/corrupt PDF blobs under 1000 bytes', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        blob: vi.fn().mockResolvedValue(new Blob(['%PDF-1.4 small'], { type: 'application/pdf' })),
      });

      await expect(downloadRenterInvoice(validBooking)).rejects.toThrow(
        'Generated PDF appears blank or corrupted'
      );
    });

    it('surfaces server error messages cleanly on HTTP failure', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: vi.fn().mockResolvedValue({ error: 'Forbidden' }),
      });

      await expect(downloadRenterInvoice(validBooking)).rejects.toThrow('Forbidden');
    });
  });

  describe('3. Dynamic Pricing & Status Normalization', () => {
    it('normalizes canonical invoice fields with 5% fee, 0% GST, and deposit', () => {
      const formatted = formatInvoiceBookingData({
        ...validBooking,
        securityDeposit: 2000,
        bookingStatus: 'CONFIRMED',
        paymentStatus: 'PAID',
      });

      expect(formatted.id).toBe('BK-TEST-12345');
      expect(formatted.renter.name).toBe('Test Renter');
      expect(formatted.listing.title).toBe('Test Sony Camera');
      expect(formatted.platformFeePct).toBe(5);
      expect(formatted.gstPct).toBe(0);
      expect(formatted.gstAmount).toBe(0);
      expect(formatted.securityDeposit).toBe(2000);
      expect(formatted.bookingStatus).toBe('CONFIRMED');
      expect(formatted.paymentStatus).toBe('PAID');
    });
  });
});
