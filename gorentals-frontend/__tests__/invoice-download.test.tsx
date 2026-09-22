import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  formatInvoiceBookingData,
  populateInvoiceTemplate,
  downloadRenterInvoice,
  GORENTLS_INVOICE_TEMPLATE_INNER_HTML,
  type InvoiceBookingData,
} from '@/utils/downloadInvoice';
import { InvoiceDownloadButton } from '@/components/InvoiceDownloadButton';
import toast from 'react-hot-toast';

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe('Direct PDF Invoice Download Suite', () => {
  const sampleBookingData: InvoiceBookingData = {
    id: 'BK-2026-HYD-9988',
    renter: {
      name: 'Sunil Kumar',
      email: 'sunil@example.com',
      phone: '+91 9876543210',
    },
    owner: {
      name: 'Ravi Teja',
      storeName: 'Hyderabad Gear Hub',
    },
    listing: {
      title: 'Sony Alpha A7 IV Camera Kit',
      pricePerDay: 2500,
    },
    totalDays: 3,
    startDate: '2026-09-25',
    endDate: '2026-09-28',
    subtotal: 7500,
    platformFee: 375,
    totalAmount: 7875,
    paymentMethod: 'Razorpay UPI',
    paidAt: '2026-09-22T08:30:00.000Z',
  };

  const createMockPdfBlob = (size = 2048) => {
    const content = '%PDF-1.4 ' + 'X'.repeat(Math.max(0, size - 9));
    return new Blob([content], { type: 'application/pdf' });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
    // Mock URL methods
    global.URL.createObjectURL = vi.fn(() => 'blob:http://localhost/mock-uuid');
    global.URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('1. formatInvoiceBookingData & Data Normalization', () => {
    it('normalizes strict InvoiceBookingData shape accurately', () => {
      const formatted = formatInvoiceBookingData(sampleBookingData);
      expect(formatted.id).toBe('BK-2026-HYD-9988');
      expect(formatted.renter.name).toBe('Sunil Kumar');
      expect(formatted.renter.email).toBe('sunil@example.com');
      expect(formatted.renter.phone).toBe('+91 9876543210');
      expect(formatted.owner.name).toBe('Ravi Teja');
      expect(formatted.owner.storeName).toBe('Hyderabad Gear Hub');
      expect(formatted.listing.title).toBe('Sony Alpha A7 IV Camera Kit');
      expect(formatted.listing.pricePerDay).toBe(2500);
      expect(formatted.totalDays).toBe(3);
      expect(formatted.subtotal).toBe(7500);
      expect(formatted.platformFee).toBe(375);
      expect(formatted.totalAmount).toBe(7875);
      expect(formatted.paymentMethod).toBe('Razorpay UPI');
    });

    it('normalizes raw database Booking entity with fallback fields', () => {
      const rawEntity = {
        id: 'db-uuid-1234',
        renter: { fullName: 'Priya Sharma', email: 'priya@gmail.com' },
        owner: { fullName: 'Kiran Reddy' },
        listing: { title: 'DJI Ronin RS3 Gimbal', price_per_day: 1200 },
        total_days: 2,
        start_date: '2026-10-01',
        end_date: '2026-10-03',
        rental_amount: 2400,
        platform_fee: 120,
        total_amount: 2520,
        razorpayPaymentId: 'pay_ABC123456789',
        createdAt: '2026-09-22T10:00:00Z',
      };

      const formatted = formatInvoiceBookingData(rawEntity);
      expect(formatted.id).toBe('db-uuid-1234');
      expect(formatted.renter.name).toBe('Priya Sharma');
      expect(formatted.owner.name).toBe('Kiran Reddy');
      expect(formatted.owner.storeName).toBe('Kiran Reddy');
      expect(formatted.listing.title).toBe('DJI Ronin RS3 Gimbal');
      expect(formatted.listing.pricePerDay).toBe(1200);
      expect(formatted.subtotal).toBe(2400);
      expect(formatted.platformFee).toBe(120);
      expect(formatted.totalAmount).toBe(2520);
      expect(formatted.paymentMethod).toBe('Razorpay');
    });

    it('throws descriptive error if booking data is null or undefined', () => {
      expect(() => formatInvoiceBookingData(null)).toThrow('Cannot format undefined booking data');
    });

    it('downloadRenterInvoice rejects null booking payload', async () => {
      await expect(downloadRenterInvoice(null)).rejects.toThrow('Booking data is required to generate an invoice.');
    });
  });

  describe('2. Template Structure & Compliance', () => {
    it('contains GoRentls green brand color #10b981', () => {
      expect(GORENTLS_INVOICE_TEMPLATE_INNER_HTML).toContain('#10b981');
    });

    it('replaces all placeholders with formatted data without leaving unparsed {{TAGS}}', () => {
      const renderedHtml = populateInvoiceTemplate(GORENTLS_INVOICE_TEMPLATE_INNER_HTML, sampleBookingData);

      expect(renderedHtml).toContain('BK-2026-HYD-9988');
      expect(renderedHtml).toContain('Sunil Kumar');
      expect(renderedHtml).toContain('sunil@example.com');
      expect(renderedHtml).toContain('Ravi Teja');
      expect(renderedHtml).toContain('Hyderabad Gear Hub');
      expect(renderedHtml).toContain('Sony Alpha A7 IV Camera Kit');
      expect(renderedHtml).toContain('2,500');
      expect(renderedHtml).toContain('7,500');
      expect(renderedHtml).toContain('375');
      expect(renderedHtml).toContain('7,875');
      expect(renderedHtml).toContain('Razorpay UPI');

      expect(renderedHtml).not.toMatch(/\{\{[A-Z_]+\}\}/);
    });
  });

  describe('3. downloadRenterInvoice Direct Stream Execution', () => {
    it('fetches PDF from server route and triggers browser anchor download', async () => {
      const mockBlob = createMockPdfBlob(3500);
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        blob: vi.fn().mockResolvedValue(mockBlob),
      } as any);

      await downloadRenterInvoice(sampleBookingData);

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/invoices/BK-2026-HYD-9988/pdf'),
        expect.anything()
      );
      expect(global.URL.createObjectURL).toHaveBeenCalledWith(mockBlob);
    });

    it('rejects with error if PDF payload is below 1000 bytes guardrail', async () => {
      const tinyEmptyBlob = createMockPdfBlob(250);
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        blob: vi.fn().mockResolvedValue(tinyEmptyBlob),
      } as any);

      await expect(downloadRenterInvoice(sampleBookingData)).rejects.toThrow(
        'Generated PDF appears blank or corrupted'
      );
    });

    it('rejects with server error message if response is not ok', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        json: vi.fn().mockResolvedValue({ error: 'Booking not found' }),
      } as any);

      await expect(downloadRenterInvoice(sampleBookingData)).rejects.toThrow('Booking not found');
    });
  });

  describe('4. InvoiceDownloadButton Component UX & Error Handling', () => {
    it('renders button with accessible label and default state', () => {
      render(<InvoiceDownloadButton booking={sampleBookingData} />);

      const button = screen.getByRole('button', { name: /download rental invoice as pdf/i });
      expect(button).toBeDefined();
      expect(button.getAttribute('aria-busy')).toBe('false');
      expect(button.textContent).toContain('Download Invoice');
    });

    it('transitions to loading state while generating and triggers onSuccess', async () => {
      const mockBlob = createMockPdfBlob(4000);
      global.fetch = vi.fn().mockImplementation(
        () =>
          new Promise((res) =>
            setTimeout(
              () =>
                res({
                  ok: true,
                  blob: vi.fn().mockResolvedValue(mockBlob),
                }),
              50
            )
          )
      );

      const onSuccess = vi.fn();
      render(<InvoiceDownloadButton booking={sampleBookingData} onSuccess={onSuccess} />);

      const button = screen.getByRole('button', { name: /download rental invoice as pdf/i });
      fireEvent.click(button);

      // Immediately enters loading state
      expect(button.getAttribute('aria-busy')).toBe('true');
      expect(button.hasAttribute('disabled')).toBe(true);
      expect(button.textContent).toContain('Generating PDF...');

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalled();
        expect(toast.success).toHaveBeenCalledWith('Invoice downloaded successfully!');
      });

      // Returns to idle state
      expect(button.getAttribute('aria-busy')).toBe('false');
      expect(button.hasAttribute('disabled')).toBe(false);
    });

    it('displays user error message and triggers onError callback on failure', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: vi.fn().mockResolvedValue({ error: 'Network download timeout' }),
      } as any);

      const onError = vi.fn();
      render(<InvoiceDownloadButton booking={sampleBookingData} onError={onError} />);

      const button = screen.getByRole('button', { name: /download rental invoice as pdf/i });
      fireEvent.click(button);

      await waitFor(() => {
        expect(onError).toHaveBeenCalledWith(expect.any(Error));
        expect(toast.error).toHaveBeenCalledWith('Network download timeout');
      });

      // Error banner rendered
      expect(screen.getByRole('alert')).toBeDefined();
      expect(screen.getByRole('alert').textContent).toContain('Network download timeout');
      expect(button.getAttribute('aria-busy')).toBe('false');
    });

    it('respects disabled prop and ignores clicks when disabled', () => {
      global.fetch = vi.fn();

      render(<InvoiceDownloadButton booking={sampleBookingData} disabled={true} />);

      const button = screen.getByRole('button', { name: /download rental invoice as pdf/i });
      expect(button.hasAttribute('disabled')).toBe(true);

      fireEvent.click(button);
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });
});
