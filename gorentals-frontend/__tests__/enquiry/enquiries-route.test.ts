import { describe, it, expect, vi, beforeEach } from 'vitest';
import { futureISTDate } from '../helpers/ist-dates';
import { NextRequest } from 'next/server';

// Mock Supabase admin client
const mockInsertNotification = vi.fn().mockResolvedValue({ error: null });
const mockInsertEnquiry = vi.fn();
const mockSelectListing = vi.fn();

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: vi.fn().mockReturnValue({
    from: vi.fn((table: string) => {
      if (table === 'listings') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: mockSelectListing,
            }),
          }),
        };
      }
      if (table === 'booking_enquiries') {
        return {
          insert: vi.fn((data: any) => ({
            select: vi.fn().mockReturnValue({
              single: () => mockInsertEnquiry(data),
            }),
          })),
        };
      }
      if (table === 'notifications') {
        return {
          insert: mockInsertNotification,
        };
      }
      return {};
    }),
  }),
}));

import { POST as postEnquiriesHandler } from '@/app/api/enquiries/route';

describe('POST /api/enquiries Route Handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const validPayload = {
    listingId: '11111111-2222-3333-4444-555555555555',
    customerName: 'Aarav Patel',
    customerPhone: '9876543210',
    customerEmail: 'aarav@example.com',
    startDate: futureISTDate(10),
    endDate: futureISTDate(14),
    pickupCity: 'Hyderabad',
    notes: 'Airport pickup required',
    consent: true,
  };

  const createReq = (body: any, ip = '127.0.0.1') =>
    new NextRequest('http://localhost:3000/api/enquiries', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': ip,
      },
      body: JSON.stringify(body),
    });

  it('rejects when DPDP consent is missing or false with 400 CONSENT_REQUIRED', async () => {
    const res = await postEnquiriesHandler(createReq({ ...validPayload, consent: false }, '192.168.1.1'));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.code).toBe('CONSENT_REQUIRED');
  });

  it('rejects invalid Indian phone number with 400 INVALID_PHONE', async () => {
    const res = await postEnquiriesHandler(createReq({ ...validPayload, customerPhone: '12345' }, '192.168.1.2'));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.code).toBe('INVALID_PHONE');
  });

  it('rejects invalid date range where end is before start with 400 INVALID_DATE_RANGE', async () => {
    const res = await postEnquiriesHandler(
      createReq({ ...validPayload, startDate: futureISTDate(14), endDate: futureISTDate(10) }, '192.168.1.3')
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.code).toBe('INVALID_DATE_RANGE');
  });

  it('rejects short customer name with 400 INVALID_NAME', async () => {
    const res = await postEnquiriesHandler(createReq({ ...validPayload, customerName: 'A' }, '192.168.1.4'));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.code).toBe('INVALID_NAME');
  });

  it('returns 404 when listing does not exist', async () => {
    mockSelectListing.mockResolvedValueOnce({ data: null, error: null });

    const res = await postEnquiriesHandler(createReq(validPayload, '192.168.1.5'));
    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.code).toBe('LISTING_NOT_FOUND');
  });

  it('successfully creates enquiry and delivers notification to owner when valid', async () => {
    mockSelectListing.mockResolvedValueOnce({
      data: {
        id: validPayload.listingId,
        title: 'Toyota Innova Crysta 2024',
        owner_id: 'owner-uuid-999',
        status: 'active',
        is_published: true,
      },
      error: null,
    });

    mockInsertEnquiry.mockResolvedValueOnce({
      data: {
        id: 'enquiry-uuid-1234',
        ...validPayload,
        status: 'PENDING',
      },
      error: null,
    });

    const res = await postEnquiriesHandler(createReq(validPayload, '192.168.1.6'));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.enquiryId).toBe('enquiry-uuid-1234');

    // Confirm notification was queued for owner
    expect(mockInsertNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'owner-uuid-999',
        type: 'BOOKING_ENQUIRY',
      })
    );
  });
});
