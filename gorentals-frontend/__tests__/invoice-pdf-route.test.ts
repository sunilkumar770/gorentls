import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToBuffer } from '@react-pdf/renderer';
import { InvoicePdfDocument } from '@/components/pdf/InvoicePdfDocument';
import { GET as invoicePdfRouteHandler } from '@/app/api/invoices/[id]/pdf/route';
import { NextRequest } from 'next/server';

// Mock getBooking from '@/services/bookings'
vi.mock('@/services/bookings', () => ({
  getBooking: vi.fn(async (id: string) => {
    if (id === 'non-existent') return null;
    return {
      id,
      renter: { fullName: 'Arjun Verma', email: 'arjun@example.com', phone: '+91 9123456780' },
      owner: { fullName: 'Kavita Rao', storeName: 'Kavita Lens Studio' },
      listing: { title: 'Canon EOS R5 Cinema Kit', price_per_day: 3500 },
      total_days: 4,
      start_date: '2026-10-10',
      end_date: '2026-10-14',
      rental_amount: 14000,
      platform_fee: 700,
      total_amount: 14700,
      paymentMethod: 'UPI / NetBanking',
      createdAt: '2026-09-22',
    };
  }),
}));

describe('Server-Side PDF Generator & Route Handler Suite', () => {
  const sampleData = {
    id: 'BK-CINEMA-9901',
    renter: { name: 'Arjun Verma', email: 'arjun@example.com', phone: '+91 9123456780' },
    owner: { name: 'Kavita Rao', storeName: 'Kavita Lens Studio' },
    listing: { title: 'Canon EOS R5 Cinema Kit', pricePerDay: 3500 },
    totalDays: 4,
    startDate: '2026-10-10',
    endDate: '2026-10-14',
    subtotal: 14000,
    platformFee: 700,
    totalAmount: 14700,
    paymentMethod: 'UPI / NetBanking',
    paidAt: '22 Sep 2026',
  };

  it('renderToBuffer compiles InvoicePdfDocument into a valid, deterministic PDF buffer', async () => {
    const pdfBuffer = await renderToBuffer(
      React.createElement(InvoicePdfDocument, { data: sampleData }) as any
    );

    expect(pdfBuffer).toBeDefined();
    // Valid PDF must exceed minimum threshold (> 3KB)
    expect(pdfBuffer.byteLength).toBeGreaterThan(3000);

    // Validate PDF magic bytes %PDF-
    const header = Buffer.from(pdfBuffer).subarray(0, 5).toString('utf-8');
    expect(header).toBe('%PDF-');

    // Validate PDF structural dictionary entries
    const pdfString = Buffer.from(pdfBuffer).toString('latin1');
    expect(pdfString).toContain('/Type /Page');
    expect(pdfString).toContain('/Type /Catalog');
  });

  it('GET /api/invoices/[id]/pdf returns 200 with application/pdf and attachment headers', async () => {
    const req = new NextRequest('https://www.gorentls.com/api/invoices/BK-CINEMA-9901/pdf');
    const response = await invoicePdfRouteHandler(req, { params: { id: 'BK-CINEMA-9901' } });

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/pdf');
    expect(response.headers.get('Content-Disposition')).toContain('attachment; filename="GoRentls_Invoice_BK-CINEMA-9901.pdf"');
    
    const arrayBuffer = await response.arrayBuffer();
    expect(arrayBuffer.byteLength).toBeGreaterThan(3000);

    const header = Buffer.from(arrayBuffer).subarray(0, 5).toString('utf-8');
    expect(header).toBe('%PDF-');
  });

  it('GET /api/invoices/[id]/pdf returns 404 when booking is not found', async () => {
    const req = new NextRequest('https://www.gorentls.com/api/invoices/non-existent/pdf');
    const response = await invoicePdfRouteHandler(req, { params: { id: 'non-existent' } });

    expect(response.status).toBe(404);
    const data = await response.json();
    expect(data.error).toBe('Booking not found');
  });
});
