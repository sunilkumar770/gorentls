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

  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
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
      expect(formatted.owner.storeName).toBe('Kiran Reddy'); // Falls back to owner name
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

    it('downloadRenterInvoice rejects detached template elements', async () => {
      const detached = document.createElement('div');
      detached.innerHTML = '<div>Sample</div>';
      await expect(
        downloadRenterInvoice(sampleBookingData, { templateElement: detached })
      ).rejects.toThrow('Invoice template element is detached from DOM.');
    });

    it('downloadRenterInvoice rejects empty template elements', async () => {
      const emptyNode = document.createElement('div');
      document.body.appendChild(emptyNode);
      await expect(
        downloadRenterInvoice(sampleBookingData, { templateElement: emptyNode })
      ).rejects.toThrow('Invoice template element has no inner content.');
    });
  });

  describe('2. Template Structure & Compliance', () => {
    it('contains GoRentls green brand color #10b981', () => {
      expect(GORENTLS_INVOICE_TEMPLATE_INNER_HTML).toContain('#10b981');
    });

    it('contains strictly zero class or className attributes (all inline styles)', () => {
      expect(GORENTLS_INVOICE_TEMPLATE_INNER_HTML).not.toMatch(/class=["']/i);
      expect(GORENTLS_INVOICE_TEMPLATE_INNER_HTML).not.toMatch(/className=["']/i);
      expect(GORENTLS_INVOICE_TEMPLATE_INNER_HTML).toContain('style="');
    });

    it('contains Payment Confirmed status badge', () => {
      expect(GORENTLS_INVOICE_TEMPLATE_INNER_HTML).toContain('Payment Confirmed');
      expect(GORENTLS_INVOICE_TEMPLATE_INNER_HTML).toContain('Escrow Protected');
    });

    it('replaces all placeholders with formatted data without leaving unparsed {{TAGS}}', () => {
      const renderedHtml = populateInvoiceTemplate(GORENTLS_INVOICE_TEMPLATE_INNER_HTML, sampleBookingData);

      expect(renderedHtml).toContain('BK-2026-HYD-9988');
      expect(renderedHtml).toContain('Sunil Kumar');
      expect(renderedHtml).toContain('sunil@example.com');
      expect(renderedHtml).toContain('Ravi Teja');
      expect(renderedHtml).toContain('Hyderabad Gear Hub');
      expect(renderedHtml).toContain('Sony Alpha A7 IV Camera Kit');
      expect(renderedHtml).toContain('2,500'); // Formatted daily rate
      expect(renderedHtml).toContain('7,500'); // Formatted subtotal
      expect(renderedHtml).toContain('375'); // 5% fee
      expect(renderedHtml).toContain('7,875'); // Total paid
      expect(renderedHtml).toContain('Razorpay UPI');

      // Ensure no dangling template placeholders remain
      expect(renderedHtml).not.toMatch(/\{\{[A-Z_]+\}\}/);
    });
  });

  describe('3. downloadRenterInvoice DOM Isolation & Chrome Direct Save', () => {
    it('clones template offscreen, invokes html2pdf save(), and cleans up clone', async () => {
      // Setup mock hidden template in DOM
      const templateDiv = document.createElement('div');
      templateDiv.id = 'gorentls-invoice';
      templateDiv.style.display = 'none';
      templateDiv.innerHTML = GORENTLS_INVOICE_TEMPLATE_INNER_HTML;
      document.body.appendChild(templateDiv);

      // Mock html2pdf on window
      const mockSave = vi.fn().mockResolvedValue(undefined);
      const mockFrom = vi.fn().mockReturnThis();
      const mockSet = vi.fn().mockReturnThis();

      const mockHtml2Pdf = vi.fn(() => ({
        set: mockSet,
        from: mockFrom,
        save: mockSave,
      }));

      (window as any).html2pdf = mockHtml2Pdf;

      // Execute direct download
      await downloadRenterInvoice(sampleBookingData);

      // Verify html2pdf was invoked
      expect(mockHtml2Pdf).toHaveBeenCalled();
      expect(mockSet).toHaveBeenCalledWith(
        expect.objectContaining({
          filename: 'GoRentls_Invoice_BK-2026-HYD-9988.pdf',
          html2canvas: expect.objectContaining({ scale: 2, useCORS: true }),
          jsPDF: expect.objectContaining({ format: 'a4', orientation: 'portrait' }),
        })
      );
      expect(mockSave).toHaveBeenCalled();

      // Verify cloned node was removed and did not leak into DOM
      const clones = document.querySelectorAll('#gorentls-pdf-render-node, [id^="gorentls-invoice-render-"]');
      expect(clones.length).toBe(0);

      // Original hidden template remains intact
      expect(document.getElementById('gorentls-invoice')).toBeDefined();
    });

    it('guarantees clone cleanup in finally block even if html2pdf fails', async () => {
      const mockSave = vi.fn().mockRejectedValue(new Error('Canvas rasterization error'));
      const mockHtml2Pdf = vi.fn(() => ({
        set: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        save: mockSave,
      }));
      (window as any).html2pdf = mockHtml2Pdf;

      await expect(downloadRenterInvoice(sampleBookingData)).rejects.toThrow('Canvas rasterization error');

      // Clones must be cleaned up
      const clones = document.querySelectorAll('#gorentls-pdf-render-node, [id^="gorentls-invoice-render-"]');
      expect(clones.length).toBe(0);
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
      const mockSave = vi.fn().mockImplementation(() => new Promise((res) => setTimeout(res, 50)));
      (window as any).html2pdf = vi.fn(() => ({
        set: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        save: mockSave,
      }));

      const onSuccess = vi.fn();
      render(<InvoiceDownloadButton booking={sampleBookingData} onSuccess={onSuccess} />);

      const button = screen.getByRole('button', { name: /download rental invoice as pdf/i });
      fireEvent.click(button);

      // Immediately enters loading state
      expect(button.getAttribute('aria-busy')).toBe('true');
      expect(button.hasAttribute('disabled')).toBe(true);
      expect(button.textContent).toContain('Generating PDF...');

      await waitFor(() => {
        expect(mockSave).toHaveBeenCalled();
        expect(onSuccess).toHaveBeenCalled();
        expect(toast.success).toHaveBeenCalledWith('Invoice downloaded successfully!');
      });

      // Returns to idle state
      expect(button.getAttribute('aria-busy')).toBe('false');
      expect(button.hasAttribute('disabled')).toBe(false);
    });

    it('displays user error message and triggers onError callback on failure', async () => {
      (window as any).html2pdf = vi.fn(() => ({
        set: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        save: vi.fn().mockRejectedValue(new Error('Network download timeout')),
      }));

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
      const mockHtml2Pdf = vi.fn();
      (window as any).html2pdf = mockHtml2Pdf;

      render(<InvoiceDownloadButton booking={sampleBookingData} disabled={true} />);

      const button = screen.getByRole('button', { name: /download rental invoice as pdf/i });
      expect(button.hasAttribute('disabled')).toBe(true);

      fireEvent.click(button);
      expect(mockHtml2Pdf).not.toHaveBeenCalled();
    });
  });
});
