/** @vitest-environment node */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { resolveAccountType, getOwnerWorkspaceState, buildViewer } from '@/lib/roleResolver';
import { createMockToken, MOCK_USERS } from './remediation/helpers/testUtils';
import { middleware } from '@/middleware';
import { NextRequest } from 'next/server';

describe('Admin Flow Canonical Unit Tests', () => {
  const TEST_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';

  beforeEach(() => {
    vi.stubEnv('SUPABASE_JWT_SECRET', TEST_SECRET);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
  });
  describe('Role Resolution for Administrative Accounts', () => {
    it('resolves account types correctly for ADMIN and SUPER_ADMIN', () => {
      expect(resolveAccountType('ADMIN', null)).toBe('ADMIN');
      expect(resolveAccountType(null, 'ADMIN')).toBe('ADMIN');
      expect(resolveAccountType('ROLE_ADMIN', null)).toBe('ADMIN');
      expect(resolveAccountType('SUPER_ADMIN', null)).toBe('SUPER_ADMIN');
      expect(resolveAccountType('ROLE_SUPER_ADMIN', null)).toBe('SUPER_ADMIN');
      expect(resolveAccountType('RENTER', null)).toBe('RENTER');
      expect(resolveAccountType('OWNER', null)).toBe('OWNER');
    });

    it('returns OWNER_READY for ADMIN and SUPER_ADMIN regardless of listingCount or verification', () => {
      expect(getOwnerWorkspaceState('ADMIN', false, 0)).toBe('OWNER_READY');
      expect(getOwnerWorkspaceState('ADMIN', true, 10)).toBe('OWNER_READY');
      expect(getOwnerWorkspaceState('SUPER_ADMIN', false, 0)).toBe('OWNER_READY');
      expect(getOwnerWorkspaceState('SUPER_ADMIN', true, 5)).toBe('OWNER_READY');
      expect(getOwnerWorkspaceState('RENTER', true, 5)).toBe('RENTER_ONLY');
      expect(getOwnerWorkspaceState('OWNER', false, 0)).toBe('OWNER_SETUP');
    });

    it('buildViewer sets shellBadge to Admin and isOwner to true for admin users', () => {
      const adminViewer = buildViewer(
        { id: 'admin-1', role: 'ADMIN', userType: 'ADMIN', fullName: 'System Admin' },
        '/admin',
        null
      );
      expect(adminViewer.shellBadge).toBe('Admin');
      expect(adminViewer.accountType).toBe('ADMIN');
      expect(adminViewer.isOwner).toBe(true);

      const superAdminViewer = buildViewer(
        { id: 'admin-2', role: 'SUPER_ADMIN', userType: 'SUPER_ADMIN', fullName: 'Super Administrator' },
        '/dashboard',
        null
      );
      expect(superAdminViewer.shellBadge).toBe('Admin');
      expect(superAdminViewer.accountType).toBe('SUPER_ADMIN');
      expect(superAdminViewer.isOwner).toBe(true);
    });
  });

  describe('Middleware RBAC for Admin Paths', () => {
    it('redirects unauthenticated requests on /admin to /login', async () => {
      const req = new NextRequest(new URL('https://www.gorentls.com/admin'));
      const res = await middleware(req);
      expect(res.headers.get('location')).toContain('/login');
    });

    it('redirects non-admin authenticated users on /admin to /dashboard', async () => {
      const renterToken = createMockToken(MOCK_USERS.renter);
      const req = new NextRequest(new URL('https://www.gorentls.com/admin'), {
        headers: {
          cookie: `gorentals_token=${renterToken}`,
        },
      });
      const res = await middleware(req);
      expect(res.headers.get('location')).toContain('/dashboard');
    });

    it('allows admin users with verified ADMIN JWT token to access /admin', async () => {
      const adminToken = createMockToken(MOCK_USERS.admin);
      const req = new NextRequest(new URL('https://www.gorentls.com/admin'), {
        headers: {
          cookie: `gorentals_token=${adminToken}`,
        },
      });
      const res = await middleware(req);
      // Not redirected (200 pass-through)
      expect(res.status).toBe(200);
      expect(res.headers.get('location')).toBeNull();
      // Public response does not leak identity headers; forwarded on internal request headers
      expect(res.headers.get('x-user-id')).toBeNull();
      expect(res.headers.get('x-user-role')).toBeNull();
      expect(res.headers.get('x-middleware-request-x-user-id')).toBe(MOCK_USERS.admin.id);
      expect(res.headers.get('x-middleware-request-x-user-role')).toBe('ADMIN');
    });

    it('allows super_admin users with verified SUPER_ADMIN JWT token to access /admin', async () => {
      const superAdminUser = {
        ...MOCK_USERS.admin,
        id: '50000000-0000-0000-0000-000000000005',
        role: 'SUPER_ADMIN' as const,
        userType: 'SUPER_ADMIN' as const,
      };
      const superAdminToken = createMockToken(superAdminUser);
      const req = new NextRequest(new URL('https://www.gorentls.com/admin'), {
        headers: {
          cookie: `gorentals_token=${superAdminToken}`,
        },
      });
      const res = await middleware(req);
      expect(res.status).toBe(200);
      expect(res.headers.get('location')).toBeNull();
      expect(res.headers.get('x-user-id')).toBeNull();
      expect(res.headers.get('x-user-role')).toBeNull();
      expect(res.headers.get('x-middleware-request-x-user-id')).toBe(superAdminUser.id);
      expect(res.headers.get('x-middleware-request-x-user-role')).toBe('SUPER_ADMIN');
    });

    it('preserves admin subpath access for authorized admin requests', async () => {
      const adminToken = createMockToken(MOCK_USERS.admin);
      const req = new NextRequest(new URL('https://www.gorentls.com/admin/kyc-review'), {
        headers: {
          cookie: `gorentals_token=${adminToken}`,
        },
      });
      const res = await middleware(req);
      expect(res.status).toBe(200);
      expect(res.headers.get('location')).toBeNull();
      expect(res.headers.get('x-user-id')).toBeNull();
      expect(res.headers.get('x-user-role')).toBeNull();
      expect(res.headers.get('x-middleware-request-x-user-role')).toBe('ADMIN');
    });
  });
});
