import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  validateFullKycSubmission: vi.fn(),
  revalidatePath: vi.fn(),
  existingAppMaybeSingle: vi.fn(),
  declarationsInsert: vi.fn(),
  taxProfileUpsert: vi.fn(),
  payoutMethodsUpsert: vi.fn(),
  kycAppUpsertSingle: vi.fn(),
  userProfilesUpdateEq: vi.fn(),
  kycDraftsUpdateEq: vi.fn(),
  notificationsInsertSingle: vi.fn(),
}));

vi.mock('next/cache', () => ({
  revalidatePath: mocks.revalidatePath,
}));

vi.mock('@/lib/auth', () => ({
  getCurrentUser: mocks.getCurrentUser,
}));

vi.mock('@/lib/kyc/validation', () => ({
  validateFullKycSubmission: mocks.validateFullKycSubmission,
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => ({
    from: (table: string) => {
      switch (table) {
        case 'owner_kyc_applications':
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: mocks.existingAppMaybeSingle,
              }),
            }),
            upsert: () => ({
              select: () => ({
                single: mocks.kycAppUpsertSingle,
              }),
            }),
          };
        case 'kyc_declarations':
          return {
            insert: mocks.declarationsInsert,
          };
        case 'owner_tax_profile':
          return {
            upsert: mocks.taxProfileUpsert,
          };
        case 'payout_methods':
          return {
            upsert: mocks.payoutMethodsUpsert,
          };
        case 'user_profiles':
          return {
            update: () => ({
              eq: mocks.userProfilesUpdateEq,
            }),
          };
        case 'kyc_drafts':
          return {
            update: () => ({
              eq: mocks.kycDraftsUpdateEq,
            }),
          };
        case 'notifications':
          return {
            insert: () => ({
              select: () => ({
                single: mocks.notificationsInsertSingle,
              }),
            }),
          };
        default:
          throw new Error(`Unexpected table: ${table}`);
      }
    },
  }),
}));

import { POST } from '../src/app/api/owner/kyc/submit/route';

function makeValidRequest() {
  return new NextRequest('https://www.gorentls.com/api/owner/kyc/submit', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'user-agent': 'vitest-contract',
      'x-forwarded-for': '203.0.113.10',
    },
    body: JSON.stringify({
      store: {
        storeName: 'Test Rentals Store',
        storePhone: '9999999999',
        storeEmail: 'store@example.invalid',
        storeType: 'OTHER',
        storeAddressLine1: '1 Test Street',
        storeCity: 'Bengaluru',
        storeState: 'Karnataka',
        storePincode: '560001',
        productsDescription: 'Camera gear',
        productsQuantitySummary: '5 items',
      },
      gst: {
        gstStatus: 'unregistered',
        taxCollection: 'none',
        declarationAccepted: true,
        signedName: 'Test Owner',
      },
      payout: {
        primaryUpiId: 'owner@upi',
        holderName: 'Test Owner',
        declarationAccepted: true,
      },
      finalConsentAccepted: true,
    }),
  });
}

describe('POST /api/owner/kyc/submit notification contract', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('EMAIL_SINK_MODE', '');
    vi.stubEnv('RESEND_API_KEY', 're_test_synthetic');

    mocks.getCurrentUser.mockResolvedValue({
      id: 'owner-user-1',
      email: 'owner@example.invalid',
    });
    mocks.validateFullKycSubmission.mockReturnValue({ valid: true });
    mocks.existingAppMaybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.declarationsInsert.mockResolvedValue({ error: null });
    mocks.taxProfileUpsert.mockResolvedValue({ error: null });
    mocks.payoutMethodsUpsert.mockResolvedValue({ error: null });
    mocks.kycAppUpsertSingle.mockResolvedValue({
      data: { id: 'kyc-app-123', status: 'SUBMITTED' },
      error: null,
    });
    mocks.userProfilesUpdateEq.mockResolvedValue({ error: null });
    mocks.kycDraftsUpdateEq.mockResolvedValue({ error: null });
    mocks.notificationsInsertSingle.mockResolvedValue({
      data: { id: 'notif-1' },
      error: null,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('returns honest accepted/persisted channel statuses on Resend HTTP 201', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'em_201' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await POST(makeValidRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.kycApplicationId).toBe('kyc-app-123');
    expect(body.status).toBe('SUBMITTED');
    expect(body.notification.success).toBe(true);
    expect(body.notification.notificationId).toBe('notif-1');
    expect(body.notification.channels.inApp.status).toBe('persisted');
    expect(body.notification.channels.email.status).toBe('accepted');
    expect(body.notification.retryableChannels).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([429, 503])(
    'retains submission receipt and flags email as retryable on Resend HTTP %i',
    async (status) => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('provider error', { status })));

      const res = await POST(makeValidRequest());
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.success).toBe(true);
      expect(body.kycApplicationId).toBe('kyc-app-123');
      expect(body.status).toBe('SUBMITTED');
      expect(body.notification.success).toBe(false);
      expect(body.notification.channels.inApp.ok).toBe(true);
      expect(body.notification.channels.email.ok).toBe(false);
      expect(body.notification.channels.email.httpStatus).toBe(status);
      expect(body.notification.channels.email.retryable).toBe(true);
      expect(body.notification.retryableChannels).toEqual(['email']);

      const logged = warnSpy.mock.calls
        .flat()
        .map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg)))
        .join(' ');
      expect(logged).toContain('kyc-app-123');
      expect(logged).not.toContain('owner@example.invalid');
      expect(logged).not.toContain('store@example.invalid');
      expect(logged).not.toContain('re_test_synthetic');
    }
  );

  it('retains submission receipt and flags inApp as retryable on in-app insert error', async () => {
    mocks.notificationsInsertSingle.mockResolvedValueOnce({
      data: null,
      error: { message: 'insert denied' },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ id: 'em_ok' }), { status: 201 }))
    );

    const res = await POST(makeValidRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.kycApplicationId).toBe('kyc-app-123');
    expect(body.status).toBe('SUBMITTED');
    expect(body.notification.success).toBe(false);
    expect(body.notification.channels.inApp.ok).toBe(false);
    expect(body.notification.channels.email.ok).toBe(true);
    expect(body.notification.retryableChannels).toEqual(['inApp']);
  });

  it('retains submission receipt and skips email without calling fetch when RESEND_API_KEY is missing', async () => {
    vi.stubEnv('RESEND_API_KEY', '');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const res = await POST(makeValidRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.kycApplicationId).toBe('kyc-app-123');
    expect(body.status).toBe('SUBMITTED');
    expect(body.notification.channels.email.status).toBe('skipped');
    expect(body.notification.retryableChannels).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('retains submission receipt and flags email as retryable on thrown fetch transport error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('network reset')));

    const res = await POST(makeValidRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.kycApplicationId).toBe('kyc-app-123');
    expect(body.status).toBe('SUBMITTED');
    expect(body.notification.success).toBe(false);
    expect(body.notification.channels.email.ok).toBe(false);
    expect(body.notification.channels.email.retryable).toBe(true);
    expect(body.notification.retryableChannels).toEqual(['email']);
  });

  it('retains submission receipt and sinks email without calling fetch when EMAIL_SINK_MODE=true', async () => {
    vi.stubEnv('EMAIL_SINK_MODE', 'true');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const res = await POST(makeValidRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.kycApplicationId).toBe('kyc-app-123');
    expect(body.status).toBe('SUBMITTED');
    expect(body.notification.channels.email.status).toBe('sunk');
    expect(body.notification.retryableChannels).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails closed with HTTP 500 when existing KYC application status lookup errors', async () => {
    mocks.existingAppMaybeSingle.mockResolvedValueOnce({
      data: null,
      error: { message: 'db connection reset' },
    });

    const res = await POST(makeValidRequest());
    const body = await res.json();

    expect(res.status).toBe(500);
    expect(body.success).toBe(false);
    expect(mocks.declarationsInsert).not.toHaveBeenCalled();
  });

  it('returns HTTP 500 when user_profiles kyc_status synchronization fails', async () => {
    mocks.userProfilesUpdateEq.mockResolvedValueOnce({
      error: { message: 'profile update failed' },
    });

    const res = await POST(makeValidRequest());
    const body = await res.json();

    expect(res.status).toBe(500);
    expect(body.success).toBe(false);
    expect(mocks.notificationsInsertSingle).not.toHaveBeenCalled();
  });
});
