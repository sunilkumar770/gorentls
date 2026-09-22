import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  formatInvoiceBookingData,
  populateInvoiceTemplate,
  downloadRenterInvoice,
  GORENTLS_INVOICE_TEMPLATE_INNER_HTML,
} from '@/utils/downloadInvoice';

describe('downloadInvoice Boundary & Guardrail Unit Tests', () => {
  const validBooking = {
    id: 'BK-TEST-12345',
    renter: { name: 'Test Renter', email: 'renter@test.com' },
    owner: { name: 'Test Owner', storeName: 'Test Store' },
    listing: { title: 'Test Sony Camera', pricePerDay: 1500 },
    totalDays: 2,
    startDate: '2026-10-01',
    endDate: '2026-10-03',
    subtotal: 3000,
    platformFee: 150,
    totalAmount: 3150,
    paymentMethod: 'UPI',
    paidAt: '2026-09-22',
  };

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('1. Null / Undefined Payload Boundary Rejections', () => {
    it('rejects null rawBooking without invoking graphics libraries', async () => {
      await expect(downloadRenterInvoice(null)).rejects.toThrow(
        'Booking data is required to generate an invoice.'
      );
    });

    it('rejects undefined rawBooking without invoking graphics libraries', async () => {
      await expect(downloadRenterInvoice(undefined)).rejects.toThrow(
        'Booking data is required to generate an invoice.'
      );
    });
  });

  describe('2. DOM Template Connection Boundary Rejections', () => {
    it('rejects null templateElement when explicitly provided in options', async () => {
      await expect(
        downloadRenterInvoice(validBooking, { templateElement: null })
      ).rejects.toThrow('Invoice template element cannot be null or undefined.');
    });

    it('rejects detached templateElement where isConnected === false', async () => {
      const detachedNode = document.createElement('div');
      detachedNode.id = 'detached-template';
      detachedNode.innerHTML = '<div>Sample Content</div>';
      // Deliberately NOT appended to document.body (isConnected === false)
      expect(detachedNode.isConnected).toBe(false);

      await expect(
        downloadRenterInvoice(validBooking, { templateElement: detachedNode })
      ).rejects.toThrow('Invoice template element is detached from DOM.');
    });

    it('rejects empty templateElement containing no child nodes or text', async () => {
      const emptyNode = document.createElement('div');
      emptyNode.id = 'empty-template';
      document.body.appendChild(emptyNode);
      expect(emptyNode.isConnected).toBe(true);

      await expect(
        downloadRenterInvoice(validBooking, { templateElement: emptyNode })
      ).rejects.toThrow('Invoice template element has no inner content.');
    });

    it('rejects empty DOM template found by id when isConnected is true but content is blank', async () => {
      const domNode = document.createElement('div');
      domNode.id = 'gorentls-invoice';
      document.body.appendChild(domNode);
      expect(domNode.isConnected).toBe(true);

      await expect(downloadRenterInvoice(validBooking)).rejects.toThrow(
        'Invoice template element has no inner content.'
      );
    });
  });

  describe('3. Template Data Sanitization & Formatting Boundary', () => {
    it('successfully populates canonical template with currency and labels', () => {
      const formatted = formatInvoiceBookingData(validBooking);
      const populated = populateInvoiceTemplate(GORENTLS_INVOICE_TEMPLATE_INNER_HTML, formatted);

      expect(populated).toContain('BK-TEST-12345');
      expect(populated).toContain('Test Renter');
      expect(populated).toContain('Test Sony Camera');
      expect(populated).toContain('3,000');
      expect(populated).toContain('3,150');
      expect(populated).not.toMatch(/\{\{[A-Z_]+\}\}/);
    });
  });
});
