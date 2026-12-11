import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';

const mockCheckRateLimit = vi.fn();
const mockVerifyTurnstileToken = vi.fn();
const mockInsert = vi.fn();
const mockSelect = vi.fn();
const mockMaybeSingle = vi.fn();

vi.mock('@/utils/rateLimiter', () => ({
  checkRateLimit: (...args: unknown[]) => mockCheckRateLimit(...args),
}));

vi.mock('@/lib/turnstile', () => ({
  verifyTurnstileToken: (...args: unknown[]) => mockVerifyTurnstileToken(...args),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: () => ({
    from: () => ({
      insert: mockInsert,
    }),
  }),
}));

function makeContactRequest(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost/api/contact', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': '203.0.113.10',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/contact', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('TURNSTILE_SECRET_KEY', '');

    mockCheckRateLimit.mockResolvedValue({
      isBlocked: false,
      limit: 60,
      remaining: 59,
      retryAfterSeconds: 0,
    });

    mockVerifyTurnstileToken.mockResolvedValue({ success: true });
    mockMaybeSingle.mockResolvedValue({ data: { id: 'ref-contact-123' }, error: null });
    mockSelect.mockReturnValue({ maybeSingle: mockMaybeSingle });
    mockInsert.mockReturnValue({ select: mockSelect });
  });

  it('returns 400 when validation fails (short name, invalid email, or short message)', async () => {
    const res = await POST(
      makeContactRequest({
        name: 'A',
        email: 'not-an-email',
        message: 'Too short',
      })
    );
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.message).toBeTruthy();
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it('returns 429 with Retry-After header when rate limited', async () => {
    mockCheckRateLimit.mockResolvedValue({
      isBlocked: true,
      limit: 3,
      remaining: 0,
      retryAfterSeconds: 45,
    });

    const res = await POST(
      makeContactRequest({
        name: 'Ananya Rao',
        email: 'ananya@example.com',
        message: 'Checking availability for a 12-seater tempo traveller next weekend.',
      })
    );
    const json = await res.json();

    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('45');
    expect(json.error).toBe('Too Many Requests');
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it('persists valid submission to contact_messages and returns 200 with referenceId', async () => {
    const res = await POST(
      makeContactRequest({
        name: 'Ananya Rao',
        email: 'ananya@example.com',
        message: 'I would like to partner our 5-car tourist fleet in Hyderabad.',
      })
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.referenceId).toBe('ref-contact-123');
    expect(mockCheckRateLimit).toHaveBeenCalledWith('203.0.113.10', undefined, '/api/contact');
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Ananya Rao',
        email: 'ananya@example.com',
        message: 'I would like to partner our 5-car tourist fleet in Hyderabad.',
      })
    );
  });

  it('falls back cleanly to 200 with referenceId when contact_messages table is missing', async () => {
    mockMaybeSingle.mockResolvedValue({
      data: null,
      error: { code: 'PGRST205', message: 'Could not find the table public.contact_messages' },
    });

    const res = await POST(
      makeContactRequest({
        name: 'Vikram Menon',
        email: 'vikram@example.com',
        message: 'Following up on booking #4821 invoice copy for our corporate trip.',
      })
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(typeof json.referenceId).toBe('string');
    expect(json.referenceId.length).toBeGreaterThan(10);
  });

  it('enforces Turnstile verification when TURNSTILE_SECRET_KEY is configured', async () => {
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'secret-test-key');
    mockVerifyTurnstileToken.mockResolvedValue({ success: false, errorCodes: ['invalid-input-response'] });

    const res = await POST(
      makeContactRequest({
        name: 'Ananya Rao',
        email: 'ananya@example.com',
        message: 'Need assistance with KYC documents for our travel agency.',
        turnstileToken: 'bad-token',
      })
    );

    expect(res.status).toBe(400);
    expect(mockVerifyTurnstileToken).toHaveBeenCalledWith('bad-token', '203.0.113.10');
    expect(mockInsert).not.toHaveBeenCalled();
  });
});
