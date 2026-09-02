import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateTestJWT } from '../helpers/mockHarness';

// We mock next/headers cookies
const mockCookieStore = {
  get: vi.fn(),
  set: vi.fn(),
  getAll: vi.fn(),
};

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => mockCookieStore),
  headers: vi.fn(async () => new Map()),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

const VALID_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';

describe('Batch 1: SEC-02 & BKG-01 Authorization & Ownership Server Action Guards', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_JWT_SECRET', VALID_SECRET);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key');
    vi.clearAllMocks();
  });

  it('should verify that test JWT helper generates tokens with verified claims', async () => {
    const renterToken = generateTestJWT(
      { sub: 'renter-uuid-1', userType: 'RENTER', email: 'renter@test.com' },
      VALID_SECRET
    );
    const { verifyAndParseToken } = await import('@/utils/jwt');
    const claims = await verifyAndParseToken(renterToken);
    expect(claims?.sub).toBe('renter-uuid-1');
    expect(claims?.role).toBe('RENTER');
  });
});
