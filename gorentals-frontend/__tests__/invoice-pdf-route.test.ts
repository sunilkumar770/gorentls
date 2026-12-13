import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToBuffer } from '@react-pdf/renderer';
import { InvoicePdfDocument } from '@/components/pdf/InvoicePdfDocument';
import { renderInvoicePdf } from '@/services/invoicePdf';
import { GET as invoicePdfRouteHandler } from '@/app/api/invoices/[id]/pdf/route';
import { NextRequest } from 'next/server';

// Mock Supabase admin and server clients
const mockUser = {
  id: 'usr-renter-1122',
  email: 'arjun@example.com',
  app_metadata: { role: 'authenticated' },
  user_metadata: {},
};

let currentAuthenticatedUser: any = null;
let mockBookingRecord: any = null;
let mockFetchError: any = null;

vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn(() => ({
    auth: {
      getUser: vi.fn(async () => {
        if (!currentAuthenticatedUser) {
          return { data: { user: null }, error: new Error('Unauthorized') };
        }
        return { data: { user: currentAuthenticatedUser }, error: null };
      }),
    },
  })),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    auth: {
      getUser: vi.fn(async () => {
        if (!currentAuthenticatedUser) {
          return { data: { user: null }, error: new Error('Unauthorized') };
        }
        return { data: { user: currentAuthenticatedUser }, error: null };
      }),
    },
  })),
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: vi.fn(() => ({
    from: vi.fn((table: string) => ({
      select: vi.fn(() => ({
        eq: vi.fn((_col: string, val: any) => ({
          maybeSingle: vi.fn(async () => {
            if (table === 'users') {
              const isAdminUser =
                val === 'usr-admin-7788' || currentAuthenticatedUser?.app_metadata?.role === 'admin';
              return {
                data: currentAuthenticatedUser
                  ? { id: val, user_type: isAdminUser ? 'ADMIN' : 'RENTER', is_active: true }
                  : null,
                error: null,
              };
            }
            return {
              data: mockBookingRecord,
              error: mockFetchError,
            };
          }),
        })),
      })),
    })),
  })),
}));

describe('Server-Side PDF Generator & Route Handler Suite', () => {
  const sampleBooking = {
    id: 'BK-CINEMA-9901',
    renter_id: 'usr-renter-1122',
    owner_id: 'usr-owner-3344',
    renter: { full_name: 'Arjun Verma', email: 'arjun@example.com', phone: '+91 9123456780' },
    listings: {
      id: 'lst-1',
      title: 'Canon EOS R5 Cinema Kit',
      price_per_day: 3500,
      owner_id: 'usr-owner-3344',
      users: { full_name: 'Kavita Rao', email: 'kavita@example.com' },
    },
    total_days: 4,
    start_date: '2026-10-10', // audit-date-safe: static fixture
    end_date: '2026-10-14', // audit-date-safe: static fixture
    rental_amount: 14000,
    platform_fee: 700,
    total_amount: 14700,
    payment_method: 'UPI / NetBanking',
    status: 'CONFIRMED',
    paid_at: '2026-09-22T08:00:00Z',
  };

  beforeEach(() => {
    currentAuthenticatedUser = null;
    mockBookingRecord = null;
    mockFetchError = null;
  });

  describe('1. Vector PDF Engine (@react-pdf/renderer)', () => {
    it('renderInvoicePdf compiles valid, deterministic vector PDF exceeding 3KB', async () => {
      const pdfBuffer = await renderInvoicePdf(sampleBooking);

      expect(pdfBuffer).toBeDefined();
      expect(pdfBuffer.byteLength).toBeGreaterThan(3000);

      // Validate PDF magic bytes %PDF-
      const header = Buffer.from(pdfBuffer).subarray(0, 5).toString('utf-8');
      expect(header).toBe('%PDF-');

      // Validate PDF structural catalog entries
      const pdfString = Buffer.from(pdfBuffer).toString('latin1');
      expect(pdfString).toContain('/Type /Page');
      expect(pdfString).toContain('/Type /Catalog');
    });

    it('renderToBuffer compiles InvoicePdfDocument component with GoRentls branding', async () => {
      const pdfBuffer = await renderToBuffer(
        React.createElement(InvoicePdfDocument, {
          data: {
            id: 'BK-TEST-101',
            renter: { name: 'Test Renter', email: 'renter@test.com' },
            owner: { name: 'Test Owner', storeName: 'Test Store' },
            listing: { title: 'Test Sony A7', pricePerDay: 2000 },
            totalDays: 2,
            startDate: '2026-10-01', // audit-date-safe: static fixture
            endDate: '2026-10-03', // audit-date-safe: static fixture
            subtotal: 4000,
            platformFee: 200,
            totalAmount: 4200,
            paymentMethod: 'UPI',
            paidAt: '01 Oct 2026',
          },
        }) as any
      );

      expect(pdfBuffer.byteLength).toBeGreaterThan(3000);
      const header = Buffer.from(pdfBuffer).subarray(0, 5).toString('utf-8');
      expect(header).toBe('%PDF-');
    });
  });

  describe('2. Route Handler Security & Response Envelopes', () => {
    it('returns 401 Unauthorized when caller has no active session cookie', async () => {
      currentAuthenticatedUser = null;

      const req = new NextRequest('https://www.gorentls.com/api/invoices/BK-CINEMA-9901/pdf');
      const response = await invoicePdfRouteHandler(req, { params: Promise.resolve({ id: 'BK-CINEMA-9901' }) });

      expect(response.status).toBe(401);
      const data = await response.json();
      expect(data.error).toBe('Unauthorized');
    });

    it('returns 404 Booking Not Found when booking does not exist in database', async () => {
      currentAuthenticatedUser = mockUser;
      mockBookingRecord = null;

      const req = new NextRequest('https://www.gorentls.com/api/invoices/BK-NONEXISTENT/pdf');
      const response = await invoicePdfRouteHandler(req, { params: Promise.resolve({ id: 'BK-NONEXISTENT' }) });

      expect(response.status).toBe(404);
      const data = await response.json();
      expect(data.error).toBe('Booking not found');
    });

    it('returns 403 Forbidden when authenticated caller is neither renter, owner, nor admin', async () => {
      currentAuthenticatedUser = {
        id: 'usr-unrelated-stranger-9999',
        email: 'stranger@example.com',
        app_metadata: { role: 'authenticated' },
        user_metadata: {},
      };
      mockBookingRecord = sampleBooking;

      const req = new NextRequest('https://www.gorentls.com/api/invoices/BK-CINEMA-9901/pdf');
      const response = await invoicePdfRouteHandler(req, { params: Promise.resolve({ id: 'BK-CINEMA-9901' }) });

      expect(response.status).toBe(403);
      const data = await response.json();
      expect(data.error).toBe('Forbidden');
    });

    it('returns 200 with vector PDF attachment when authenticated caller is the renter', async () => {
      currentAuthenticatedUser = {
        id: 'usr-renter-1122', // Matches sampleBooking.renter_id
        email: 'arjun@example.com',
        app_metadata: { role: 'authenticated' },
      };
      mockBookingRecord = sampleBooking;

      const req = new NextRequest('https://www.gorentls.com/api/invoices/BK-CINEMA-9901/pdf');
      const response = await invoicePdfRouteHandler(req, { params: Promise.resolve({ id: 'BK-CINEMA-9901' }) });

      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('application/pdf');
      expect(response.headers.get('Content-Disposition')).toContain(
        'attachment; filename="GoRentls_Invoice_BK-CINEMA-9901.pdf"'
      );

      const arrayBuffer = await response.arrayBuffer();
      expect(arrayBuffer.byteLength).toBeGreaterThan(3000);

      const header = Buffer.from(arrayBuffer).subarray(0, 5).toString('utf-8');
      expect(header).toBe('%PDF-');
    });

    it('returns 200 with vector PDF attachment when authenticated caller is the owner', async () => {
      currentAuthenticatedUser = {
        id: 'usr-owner-3344', // Matches sampleBooking.owner_id
        email: 'kavita@example.com',
        app_metadata: { role: 'authenticated' },
      };
      mockBookingRecord = sampleBooking;

      const req = new NextRequest('https://www.gorentls.com/api/invoices/BK-CINEMA-9901/pdf');
      const response = await invoicePdfRouteHandler(req, { params: Promise.resolve({ id: 'BK-CINEMA-9901' }) });

      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('application/pdf');
      expect(response.headers.get('Content-Disposition')).toContain(
        'attachment; filename="GoRentls_Invoice_BK-CINEMA-9901.pdf"'
      );
    });

    it('returns 200 with vector PDF attachment when authenticated caller is an admin', async () => {
      currentAuthenticatedUser = {
        id: 'usr-admin-7788',
        email: 'admin@gorentals.com',
        app_metadata: { role: 'admin' },
      };
      mockBookingRecord = sampleBooking;

      const req = new NextRequest('https://www.gorentls.com/api/invoices/BK-CINEMA-9901/pdf');
      const response = await invoicePdfRouteHandler(req, { params: Promise.resolve({ id: 'BK-CINEMA-9901' }) });

      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('application/pdf');
    });
  });
});
