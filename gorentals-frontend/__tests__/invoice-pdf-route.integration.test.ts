// @vitest-environment node
// ENG-04: Deterministic route contract tests — zero silent early returns.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  maybeSingle: vi.fn(),
  renderInvoicePdf: vi.fn(),
}));

vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({
    auth: { getUser: mocks.getUser },
  }),
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: mocks.maybeSingle,
        }),
      }),
    }),
  }),
}));

vi.mock('@/services/invoicePdf', () => ({
  renderInvoicePdf: mocks.renderInvoicePdf,
}));

import { GET } from '@/app/api/invoices/[id]/pdf/route';

const TEST_BOOKING_ID = '59b763ef-82c2-4711-9179-597383036432';
const NONEXISTENT_ID = '00000000-0000-0000-0000-000000000000';

describe('Invoice PDF Route — Deterministic 401, 404, and PDF Contract (ENG-04)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.renderInvoicePdf.mockResolvedValue(Buffer.from('%PDF-1.4\n%synthetic\n'));
  });

  it('returns 401 when no session cookie or token is present', async () => {
    const req = new NextRequest(`http://localhost/api/invoices/${TEST_BOOKING_ID}/pdf`);
    const res = await GET(req, { params: Promise.resolve({ id: TEST_BOOKING_ID }) });

    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toBe('Unauthorized');
  });

  it('returns 404 (not 500) for a nonexistent booking when authenticated', async () => {
    mocks.getUser.mockResolvedValueOnce({ data: { user: { id: 'renter-1', email: 'r@example.invalid' } }, error: null });
    mocks.maybeSingle.mockResolvedValueOnce({ data: null, error: null });

    const req = new NextRequest(`http://localhost/api/invoices/${NONEXISTENT_ID}/pdf`);
    const res = await GET(req, { params: Promise.resolve({ id: NONEXISTENT_ID }) });

    expect(res.status).toBe(404);
  });

  it('returns an authorized vector PDF (%PDF header) for the booking renter', async () => {
    mocks.getUser.mockResolvedValueOnce({ data: { user: { id: 'renter-1', email: 'r@example.invalid' } }, error: null });
    mocks.maybeSingle.mockResolvedValueOnce({
      data: {
        id: TEST_BOOKING_ID,
        renter_id: 'renter-1',
        listings: { owner_id: 'owner-1' },
      },
      error: null,
    });

    const req = new NextRequest(`http://localhost/api/invoices/${TEST_BOOKING_ID}/pdf`);
    const res = await GET(req, { params: Promise.resolve({ id: TEST_BOOKING_ID }) });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/pdf');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Buffer.from(bytes).subarray(0, 4).toString('utf-8')).toBe('%PDF');
    expect(mocks.renderInvoicePdf).toHaveBeenCalledTimes(1);
  });
});
