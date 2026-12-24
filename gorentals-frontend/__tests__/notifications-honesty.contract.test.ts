import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  adminInsert: vi.fn(),
  generateLink: vi.fn(),
  checkRateLimit: vi.fn(),
  headers: vi.fn(),
  getSafeOrigin: vi.fn(),
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => ({
    from: () => ({
      insert: () => ({
        select: () => ({
          single: mocks.adminInsert,
        }),
      }),
    }),
  }),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: () => ({
    auth: {
      admin: {
        generateLink: mocks.generateLink,
      },
    },
  }),
}));

vi.mock('next/headers', () => ({
  headers: mocks.headers,
}));

vi.mock('@/utils/origin', () => ({
  getSafeOrigin: mocks.getSafeOrigin,
}));

vi.mock('@/utils/rateLimiter', () => ({
  checkRateLimit: mocks.checkRateLimit,
}));

import { dispatchKycEventNotification } from '../src/lib/kyc/notifications';
import { generateRecoveryLinkAction } from '../src/app/actions/recovery';

describe('MSG-05 notification channel honesty and email sink guards', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.resetAllMocks();
    process.env = { ...originalEnv };
    delete process.env.EMAIL_SINK_MODE;
    process.env.RESEND_API_KEY = 're_test_synthetic';
    mocks.adminInsert.mockResolvedValue({ data: { id: 'notif-1' }, error: null });
    mocks.generateLink.mockResolvedValue({
      data: { properties: { action_link: 'https://example.invalid/reset' } },
      error: null,
    });
    mocks.checkRateLimit.mockResolvedValue({ isBlocked: false });
    mocks.headers.mockResolvedValue(new Headers({ host: 'www.gorentls.com' }));
    mocks.getSafeOrigin.mockReturnValue('https://www.gorentls.com');
  });

  afterEach(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
  });

  it('reports in-app failure honestly instead of returning success=true', async () => {
    mocks.adminInsert.mockResolvedValueOnce({ data: null, error: { message: 'insert denied' } });
    global.fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ id: 'em_1' }), { status: 201 }));

    const result = await dispatchKycEventNotification({
      userId: 'user-1',
      event: 'SUBMITTED',
      ownerEmail: 'owner@example.invalid',
    });

    expect(result.success).toBe(false);
    expect(result.channels?.inApp.ok).toBe(false);
    expect(result.channels?.email.ok).toBe(true);
    expect(result.channels?.email.status).toBe('accepted');
  });

  it('treats Resend 429/503 as retryable email failure', async () => {
    for (const status of [429, 503]) {
      global.fetch = vi.fn().mockResolvedValueOnce(new Response('rate limited', { status }));
      const result = await dispatchKycEventNotification({
        userId: 'user-1',
        event: 'SUBMITTED',
        ownerEmail: 'owner@example.invalid',
      });
      expect(result.channels?.inApp.ok).toBe(true);
      expect(result.channels?.email.ok).toBe(false);
      expect(result.channels?.email.httpStatus).toBe(status);
      expect(result.channels?.email.retryable).toBe(true);
    }
  });

  it('records thrown email transport errors as retryable failure', async () => {
    global.fetch = vi.fn().mockRejectedValueOnce(new Error('network reset'));
    const result = await dispatchKycEventNotification({
      userId: 'user-1',
      event: 'SUBMITTED',
      ownerEmail: 'owner@example.invalid',
    });
    expect(result.channels?.inApp.ok).toBe(true);
    expect(result.channels?.email.ok).toBe(false);
    expect(result.channels?.email.retryable).toBe(true);
  });

  it('sinks outbound KYC email without calling Resend when EMAIL_SINK_MODE=true', async () => {
    process.env.EMAIL_SINK_MODE = 'true';
    const fetchMock = vi.fn();
    global.fetch = fetchMock;

    const result = await dispatchKycEventNotification({
      userId: 'user-1',
      event: 'SUBMITTED',
      ownerEmail: 'owner@example.invalid',
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.channels?.email.status).toBe('sunk');
    expect(result.channels?.email.ok).toBe(true);
  });

  it('refuses to call Resend in generateRecoveryLinkAction when RESEND_API_KEY is missing', async () => {
    delete process.env.RESEND_API_KEY;
    const fetchMock = vi.fn();
    global.fetch = fetchMock;

    await expect(generateRecoveryLinkAction('owner@example.invalid', 'reset')).rejects.toThrow(/email service/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sinks recovery email without calling Resend when EMAIL_SINK_MODE=true', async () => {
    process.env.EMAIL_SINK_MODE = 'true';
    const fetchMock = vi.fn();
    global.fetch = fetchMock;

    const res = await generateRecoveryLinkAction('owner@example.invalid', 'reset');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.success).toBe(true);
    expect(res.deliveryStatus).toBe('sunk');
  });

  it('reports Resend 201 as accepted (not final delivery) for recovery email', async () => {
    global.fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ id: 'em_2' }), { status: 201 }));
    const res = await generateRecoveryLinkAction('owner@example.invalid', 'reset');
    expect(res.success).toBe(true);
    expect(res.deliveryStatus).toBe('accepted');
  });
});
