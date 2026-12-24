import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';


const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/dashboard/kyc/payout',
}));

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => (name === 'gorentals_token' ? { value: 'renter_token' } : undefined),
  })),
}));

vi.mock('@/utils/jwt', () => ({
  verifyAndParseToken: vi.fn(async () => ({ sub: 'renter-user-1', role: 'RENTER', exp: Math.floor(Date.now() / 1000) + 3600 })),
  isTokenExpired: vi.fn(() => false),
}));

vi.mock('@/lib/requireOwner', () => ({
  requireOwner: vi.fn(async () => ({ id: 'owner-s2-1', email: 'owner@gorentls.com', role: 'OWNER' })),
}));

vi.mock('@/lib/auth', () => ({
  resolveServerAuthSession: vi.fn(async () => ({ userId: 'renter-user-1', role: 'RENTER' })),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn(async () => ({
            data: { user_type: 'RENTER', is_active: true },
            error: null,
          })),
        })),
      })),
    })),
  })),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: vi.fn(() => ({
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn(async () => ({
            data: { user_type: 'RENTER', is_active: true },
            error: null,
          })),
        })),
      })),
    })),
  })),
  supabase: {
    auth: { getUser: vi.fn(async () => ({ data: { user: null } })) },
    channel: vi.fn(() => ({ on: vi.fn().mockReturnThis(), subscribe: vi.fn() })),
    removeChannel: vi.fn(),
  },
}));

vi.mock('react-hot-toast', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
  default: { success: vi.fn(), error: vi.fn() },
}));

import { POST as createListingPost } from '@/app/api/owner/listings/route';
import { GET as metricsGet } from '@/app/api/owner/metrics/route';
import { POST as setupFundAccountPost } from '@/app/api/owner/setup-fund-account/route';
import KycPayoutStepPage from '@/app/(dashboard)/dashboard/kyc/payout/page';


beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock-supabase-s2.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key-s2');
  vi.stubEnv('SUPABASE_JWT_SECRET', 'test-jwt-secret-key-at-least-32-chars-long!');
});

describe('Sprint 2: Owner API RBAC/Zod & KYC Payout Error Handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('BE-02: POST /api/owner/listings rejects negative self_drive_rate_paise / deposit_paise with 400', async () => {
    const req = new NextRequest('http://localhost:3000/api/owner/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        publish: true,
        title: 'Toyota Innova Crysta',
        description: 'Well-maintained 7-seater commercial MPV for outstation trips.',
        category: 'cars',
        seating_capacity: 7,
        driver_option: 'with_driver',
        price_per_day: 3500,
        security_deposit: 5000,
        self_drive_rate_paise: -500,
        deposit_paise: -100,
        location: 'Hyderabad, Telangana',
        city: 'Hyderabad',
        images: ['https://example.com/innova.jpg'],
      }),
    });

    const res = await createListingPost(req);
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
  });

  it('BE-04: GET /api/owner/metrics and POST /api/owner/setup-fund-account return 403 for RENTER', async () => {
    const metricsRes = await metricsGet();
    expect(metricsRes.status).toBe(403);

    const fundReq = new NextRequest('http://localhost:3000/api/owner/setup-fund-account', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer renter_token',
      },
      body: JSON.stringify({
        account_holder_name: 'Renter User',
        bank_account_number: '123456789012',
        ifsc_code: 'HDFC0001234',
      }),
    });
    const fundRes = await setupFundAccountPost(fundReq);
    expect(fundRes.status).toBe(403);
  });

  it('FE-05: dashboard/kyc/payout blocks forward navigation and shows error when /api/owner/kyc/draft fails', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/owner/kyc/draft') && init?.method === 'POST') {
        return new Response(JSON.stringify({ error: 'Database unavailable' }), { status: 500 });
      }
      return new Response(JSON.stringify({ success: true, draft: { stepData: {} } }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(React.createElement(KycPayoutStepPage));

    const textboxes = await screen.findAllByRole('textbox');
    const upiInput = textboxes[0];
    fireEvent.change(upiInput, { target: { value: 'owner@okhdfcbank' } });

    const checkbox = screen.getByRole('checkbox');
    fireEvent.click(checkbox);

    const submitBtn = screen.getAllByRole('button', { name: /Next: Review & Submit/i })[0];
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText(/Database unavailable|Could not save payout details/i)).toBeTruthy();
    });
    expect(mockPush).not.toHaveBeenCalledWith('/dashboard/kyc/review');

    vi.unstubAllGlobals();
  });
});
