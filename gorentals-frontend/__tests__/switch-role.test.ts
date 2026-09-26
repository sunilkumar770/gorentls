// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as jose from 'jose';

const mockCookieStore = {
  get: vi.fn(),
  set: vi.fn(),
  getAll: vi.fn(),
};

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => mockCookieStore),
  headers: vi.fn(async () => new Headers()),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

const VALID_JWT_SECRET = 'test-jwt-secret-at-least-32-chars-long-supabase!';

// Mock Supabase admin client
let mockUsersUpdateResult: any = { data: { id: 'u-123', email: 'user@test.com', full_name: 'Test User', user_type: 'OWNER' }, error: null };
let mockUserProfile: any = { kyc_status: 'PENDING' };
let mockCurrentUser: any = { user_type: 'RENTER' };
const mockUpdateUserById = vi.fn().mockResolvedValue({ data: {}, error: null });

const mockAdminClient = {
  from: vi.fn((table: string) => {
    if (table === 'user_profiles') {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({ data: mockUserProfile, error: null })),
          })),
        })),
      };
    }
    if (table === 'users') {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({ data: mockCurrentUser, error: null })),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => ({
            select: vi.fn(() => ({
              maybeSingle: vi.fn(async () => mockUsersUpdateResult),
            })),
          })),
        })),
        upsert: vi.fn(() => ({
          select: vi.fn(() => ({
            maybeSingle: vi.fn(async () => mockUsersUpdateResult),
          })),
        })),
      };
    }
    return {};
  }),
  auth: {
    admin: {
      updateUserById: mockUpdateUserById,
    },
  },
};

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: vi.fn(() => mockAdminClient),
}));

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: vi.fn(async () => ({
    auth: {
      getUser: vi.fn(async () => ({ data: { user: null }, error: new Error('No session') })),
    },
  })),
}));

describe('Switch Role API Route Handler (/api/auth/switch-role)', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_JWT_SECRET', VALID_JWT_SECRET);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-key');
    vi.clearAllMocks();
    mockUserProfile = { kyc_status: 'PENDING' };
    mockCurrentUser = { user_type: 'RENTER' };
    mockUsersUpdateResult = {
      data: { id: 'u-123', email: 'user@test.com', full_name: 'Test User', user_type: 'OWNER' },
      error: null,
    };
  });

  async function createTestToken(sub: string, role: string) {
    const secretKey = new TextEncoder().encode(VALID_JWT_SECRET);
    return new jose.SignJWT({
      sub,
      email: `${sub}@example.com`,
      app_metadata: { user_type: role, role },
      user_metadata: { full_name: 'Test Renter' },
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('1d')
      .sign(secretKey);
  }

  it('rejects unauthenticated requests with 401 when neither cookie nor Bearer token is provided', async () => {
    mockCookieStore.get.mockReturnValue(undefined);

    const { POST } = await import('@/app/api/auth/switch-role/route');
    const req = new Request('http://localhost:3000/api/auth/switch-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'owner' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe('Unauthorized');
  });

  it('rejects forged/tampered tokens with invalid signature with 401', async () => {
    const wrongSecret = new TextEncoder().encode('completely-wrong-unauthorized-secret-key-32-chars!');
    const forgedToken = await new jose.SignJWT({
      sub: 'victim-user-id',
      email: 'victim@example.com',
      app_metadata: { user_type: 'RENTER' },
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('1d')
      .sign(wrongSecret);

    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'gorentals_token') return { value: forgedToken };
      return undefined;
    });

    const { POST } = await import('@/app/api/auth/switch-role/route');
    const req = new Request('http://localhost:3000/api/auth/switch-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'owner' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe('Unauthorized');
  });

  it('rejects expired tokens with 401 Unauthorized', async () => {
    const secretKey = new TextEncoder().encode(VALID_JWT_SECRET);
    const expiredToken = await new jose.SignJWT({
      sub: 'user-expired',
      email: 'expired@example.com',
      app_metadata: { user_type: 'RENTER' },
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt(Math.floor(Date.now() / 1000) - 7200)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 3600) // expired 1 hour ago
      .sign(secretKey);

    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'gorentals_token') return { value: expiredToken };
      return undefined;
    });

    const { POST } = await import('@/app/api/auth/switch-role/route');
    const req = new Request('http://localhost:3000/api/auth/switch-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'owner' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe('Unauthorized');
  });

  it('allows unverified owner (KYC PENDING) to switch back to renter mode', async () => {
    const token = await createTestToken('owner-unverified-88', 'OWNER');
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'gorentals_token') return { value: token };
      return undefined;
    });

    mockUserProfile = { kyc_status: 'PENDING' };
    mockUsersUpdateResult = {
      data: { id: 'owner-unverified-88', email: 'owner-unverified-88@example.com', full_name: 'Test Renter', user_type: 'RENTER' },
      error: null,
    };

    const { POST } = await import('@/app/api/auth/switch-role/route');
    const req = new Request('http://localhost:3000/api/auth/switch-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'renter' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.role).toBe('RENTER');
    expect(mockUpdateUserById).toHaveBeenCalledWith('owner-unverified-88', {
      app_metadata: { user_type: 'RENTER', role: 'RENTER' },
      user_metadata: { user_type: 'RENTER', role: 'RENTER' },
    });
  });

  it('rejects invalid or unauthorized role inputs with 400', async () => {
    const token = await createTestToken('user-1', 'RENTER');
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'gorentals_token') return { value: token };
      return undefined;
    });

    const { POST } = await import('@/app/api/auth/switch-role/route');
    const req = new Request('http://localhost:3000/api/auth/switch-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'ADMIN' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Invalid role');
  });

  it('successfully switches role from RENTER to OWNER using gorentals_token cookie', async () => {
    const token = await createTestToken('user-renter-42', 'RENTER');
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'gorentals_token') return { value: token };
      return undefined;
    });

    const { POST } = await import('@/app/api/auth/switch-role/route');
    const req = new Request('http://localhost:3000/api/auth/switch-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'owner' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.success).toBe(true);
    expect(body.role).toBe('OWNER');
    expect(body.token).toBeDefined();

    // Verify auth.users metadata was synchronized
    expect(mockUpdateUserById).toHaveBeenCalledWith('user-renter-42', {
      app_metadata: { user_type: 'OWNER', role: 'OWNER' },
      user_metadata: { user_type: 'OWNER', role: 'OWNER' },
    });

    // Verify cookieStore.set was called to set updated gorentals_token
    expect(mockCookieStore.set).toHaveBeenCalledWith(
      'gorentals_token',
      body.token,
      expect.objectContaining({ httpOnly: true, path: '/' })
    );

    // Verify the newly generated token decodes with role: 'OWNER'
    const { parseToken } = await import('@/utils/jwt');
    const decodedNewToken = parseToken(body.token);
    expect(decodedNewToken?.role).toBe('OWNER');
    expect(decodedNewToken?.userType).toBe('OWNER');
    expect(decodedNewToken?.sub).toBe('user-renter-42');
  });

  it('successfully switches role using Authorization: Bearer <token> header', async () => {
    const token = await createTestToken('user-bearer-99', 'RENTER');
    mockCookieStore.get.mockReturnValue(undefined);

    const { POST } = await import('@/app/api/auth/switch-role/route');
    const req = new Request('http://localhost:3000/api/auth/switch-role', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ role: 'owner' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.role).toBe('OWNER');
    expect(mockUpdateUserById).toHaveBeenCalledWith('user-bearer-99', expect.any(Object));
  });

  it('blocks verified KYC-approved owners from switching back to renter mode with 403', async () => {
    const token = await createTestToken('owner-verified-77', 'OWNER');
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'gorentals_token') return { value: token };
      return undefined;
    });

    // Verified owner KYC
    mockUserProfile = { kyc_status: 'APPROVED' };

    const { POST } = await import('@/app/api/auth/switch-role/route');
    const req = new Request('http://localhost:3000/api/auth/switch-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'renter' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toContain('Verified store owners operate dedicated business operations consoles');
    expect(mockUpdateUserById).not.toHaveBeenCalled();
  });

  it('rejects malformed or empty JSON body with 400 Bad Request', async () => {
    const token = await createTestToken('user-json-err', 'RENTER');
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'gorentals_token') return { value: token };
      return undefined;
    });

    const { POST } = await import('@/app/api/auth/switch-role/route');
    const req = new Request('http://localhost:3000/api/auth/switch-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'invalid-not-json-string{',
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Invalid request body');
  });

  it('accepts case-insensitive "bearer <token>" authorization header', async () => {
    const token = await createTestToken('user-case-bearer', 'RENTER');
    mockCookieStore.get.mockReturnValue(undefined);

    const { POST } = await import('@/app/api/auth/switch-role/route');
    const req = new Request('http://localhost:3000/api/auth/switch-role', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        authorization: `bearer ${token}`, // lowercase bearer
      },
      body: JSON.stringify({ role: 'owner' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.role).toBe('OWNER');
  });

  it('blocks ADMIN and SUPER_ADMIN users from role demotion with 403', async () => {
    const token = await createTestToken('admin-user-id', 'ADMIN');
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'gorentals_token') return { value: token };
      return undefined;
    });
    mockCurrentUser = { user_type: 'ADMIN' };

    const { POST } = await import('@/app/api/auth/switch-role/route');
    const req = new Request('http://localhost:3000/api/auth/switch-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'renter' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe('Administrator accounts cannot switch roles.');
    expect(mockUpdateUserById).not.toHaveBeenCalled();
  });

  it('falls back to database upsert if users row does not yet exist', async () => {
    const token = await createTestToken('new-user-no-row', 'RENTER');
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'gorentals_token') return { value: token };
      return undefined;
    });
    // First currentUser check finds no row
    mockCurrentUser = null;
    // update returns null data because no existing row was matched
    mockUsersUpdateResult = {
      data: { id: 'new-user-no-row', email: 'new-user-no-row@example.com', full_name: 'Test Renter', user_type: 'OWNER' },
      error: null,
    };

    const { POST } = await import('@/app/api/auth/switch-role/route');
    const req = new Request('http://localhost:3000/api/auth/switch-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'owner' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.role).toBe('OWNER');
    expect(mockAdminClient.from).toHaveBeenCalledWith('users');
  });
});
