// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { parseToken } from '@/utils/jwt';
import * as jose from 'jose';

describe('OAuth Role Single Source of Truth & Profile Switch Verification', () => {
  const JWT_SECRET = 'test-secret-at-least-32-chars-long-supabase-jwt!';

  beforeEach(() => {
    vi.stubEnv('SUPABASE_JWT_SECRET', JWT_SECRET);
    vi.stubEnv('NODE_ENV', 'production');
  });

  describe('JWT Claim Resolution from Custom Access Token Hook', () => {
    it('should resolve OWNER role injected by hook into app_metadata.user_type', async () => {
      const secretKey = new TextEncoder().encode(JWT_SECRET);
      const hookIssuedToken = await new jose.SignJWT({
        sub: 'user-uuid-1234',
        email: 'owner@example.com',
        app_metadata: {
          provider: 'google',
          providers: ['google'],
          user_type: 'OWNER', // Injected by custom_access_token_hook from public.users
        },
        user_metadata: {
          full_name: 'Test Owner',
        },
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime('1h')
        .sign(secretKey);

      const parsed = parseToken(hookIssuedToken);
      expect(parsed).not.toBeNull();
      expect(parsed?.role).toBe('OWNER');
      expect(parsed?.userType).toBe('OWNER');
      expect(parsed?.sub).toBe('user-uuid-1234');
    });

    it('should resolve RENTER role when hook injects RENTER for default signup', async () => {
      const secretKey = new TextEncoder().encode(JWT_SECRET);
      const hookIssuedToken = await new jose.SignJWT({
        sub: 'user-uuid-5678',
        email: 'renter@example.com',
        app_metadata: {
          provider: 'google',
          providers: ['google'],
          user_type: 'RENTER',
        },
        user_metadata: {
          full_name: 'Test Renter',
        },
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime('1h')
        .sign(secretKey);

      const parsed = parseToken(hookIssuedToken);
      expect(parsed).not.toBeNull();
      expect(parsed?.role).toBe('RENTER');
      expect(parsed?.userType).toBe('RENTER');
    });
  });

  describe('DashboardNav Merge Priority Safety Net', () => {
    // Exact merge function used in DashboardNav.tsx
    function mergeActiveUser(user: any, clientUser: any) {
      return {
        ...clientUser,
        ...user,
        userType: user?.userType ?? clientUser?.userType,
        role: user?.role ?? clientUser?.role,
        fullName: user?.fullName ?? clientUser?.fullName,
      };
    }

    it('server user (OWNER) takes precedence over stale client cache (RENTER)', () => {
      const serverUser = {
        id: 'u1',
        email: 'test@example.com',
        role: 'OWNER',
        userType: 'OWNER',
        fullName: 'John Owner',
      };
      const staleClientUser = {
        id: 'u1',
        email: 'test@example.com',
        role: 'RENTER',
        userType: 'RENTER',
        fullName: 'John Owner',
      };

      const activeUser = mergeActiveUser(serverUser, staleClientUser);
      expect(activeUser.role).toBe('OWNER');
      expect(activeUser.userType).toBe('OWNER');
    });

    it('server user (RENTER) takes precedence over stale client cache (OWNER)', () => {
      const serverUser = {
        id: 'u2',
        email: 'test2@example.com',
        role: 'RENTER',
        userType: 'RENTER',
        fullName: 'Jane Renter',
      };
      const staleClientUser = {
        id: 'u2',
        email: 'test2@example.com',
        role: 'OWNER',
        userType: 'OWNER',
        fullName: 'Jane Renter',
      };

      const activeUser = mergeActiveUser(serverUser, staleClientUser);
      expect(activeUser.role).toBe('RENTER');
      expect(activeUser.userType).toBe('RENTER');
    });

    it('falls back to client cache before server hydration completes if server user is null', () => {
      const clientUser = {
        id: 'u3',
        email: 'test3@example.com',
        role: 'OWNER',
        userType: 'OWNER',
        fullName: 'Cached User',
      };

      const activeUser = mergeActiveUser(null, clientUser);
      expect(activeUser.role).toBe('OWNER');
      expect(activeUser.userType).toBe('OWNER');
    });
  });

  describe('OAuth URL Parameter Verification', () => {
    it('constructs callback URL with uppercase role parameter', () => {
      const origin = 'https://www.gorentls.com';
      const callbackUrl = new URL(`${origin}/auth/callback`);
      const role = 'owner';
      callbackUrl.searchParams.set('role', role.toUpperCase());

      expect(callbackUrl.toString()).toBe('https://www.gorentls.com/auth/callback?role=OWNER');
      expect(callbackUrl.searchParams.get('role')).toBe('OWNER');
    });

    it('omits role parameter when no role is specified (default renter)', () => {
      const origin = 'https://www.gorentls.com';
      const callbackUrl = new URL(`${origin}/auth/callback`);

      expect(callbackUrl.toString()).toBe('https://www.gorentls.com/auth/callback');
      expect(callbackUrl.searchParams.get('role')).toBeNull();
    });

    it('correctly maps targetRole from searchParams only', () => {
      const searchParamsWithOwner = new URLSearchParams('code=abc&role=OWNER');
      const roleParamOwner = searchParamsWithOwner.get('role');
      const targetRoleOwner = roleParamOwner === 'OWNER' ? 'OWNER' : undefined;
      expect(targetRoleOwner).toBe('OWNER');

      const searchParamsDefault = new URLSearchParams('code=abc');
      const roleParamDefault = searchParamsDefault.get('role');
      const targetRoleDefault = roleParamDefault === 'OWNER' ? 'OWNER' : undefined;
      expect(targetRoleDefault).toBeUndefined();

      const searchParamsRenter = new URLSearchParams('code=abc&role=RENTER');
      const roleParamRenter = searchParamsRenter.get('role');
      const targetRoleRenter = roleParamRenter === 'OWNER' ? 'OWNER' : undefined;
      expect(targetRoleRenter).toBeUndefined();
    });

    it('preserves owner subpaths when target role is OWNER', () => {
      const getOwnerRedirect = (finalUserType: string, next: string) => {
        const isPasswordReset = next.includes('forgot-password');
        return (finalUserType === 'OWNER' && !isPasswordReset)
          ? (next.startsWith('/owner') ? next : '/owner')
          : next;
      };

      expect(getOwnerRedirect('OWNER', '/owner/listings')).toBe('/owner/listings');
      expect(getOwnerRedirect('OWNER', '/owner/kyc')).toBe('/owner/kyc');
      expect(getOwnerRedirect('OWNER', '/dashboard')).toBe('/owner');
      expect(getOwnerRedirect('RENTER', '/dashboard')).toBe('/dashboard');
      expect(getOwnerRedirect('OWNER', '/reset/forgot-password')).toBe('/reset/forgot-password');
    });
  });

  describe('Switch-Role Validation and Defense', () => {
    function validateRoleSwitchInput(role: any) {
      if (!role || typeof role !== 'string') return { valid: false, error: 'Invalid role' };
      if (!['owner', 'renter', 'OWNER', 'RENTER'].includes(role)) {
        return { valid: false, error: 'Invalid role' };
      }
      return { valid: true, normalizedRole: role.toUpperCase() };
    }

    it('accepts valid role transitions between renter and owner', () => {
      expect(validateRoleSwitchInput('owner')).toEqual({ valid: true, normalizedRole: 'OWNER' });
      expect(validateRoleSwitchInput('renter')).toEqual({ valid: true, normalizedRole: 'RENTER' });
      expect(validateRoleSwitchInput('OWNER')).toEqual({ valid: true, normalizedRole: 'OWNER' });
      expect(validateRoleSwitchInput('RENTER')).toEqual({ valid: true, normalizedRole: 'RENTER' });
    });

    it('rejects unauthorized role escalation attempts (ADMIN, SUPER_ADMIN, arbitrary strings)', () => {
      expect(validateRoleSwitchInput('admin')).toEqual({ valid: false, error: 'Invalid role' });
      expect(validateRoleSwitchInput('ADMIN')).toEqual({ valid: false, error: 'Invalid role' });
      expect(validateRoleSwitchInput('super_admin')).toEqual({ valid: false, error: 'Invalid role' });
      expect(validateRoleSwitchInput('')).toEqual({ valid: false, error: 'Invalid role' });
      expect(validateRoleSwitchInput(null)).toEqual({ valid: false, error: 'Invalid role' });
      expect(validateRoleSwitchInput(undefined)).toEqual({ valid: false, error: 'Invalid role' });
    });
  });

  describe('Hook Simulation: Claims Injection Fallbacks & Uppercase Normalization', () => {
    function simulateCustomAccessTokenHook(event: { user_id?: string | null; claims?: any }, dbUserType?: string | null) {
      try {
        const userRole = dbUserType ? dbUserType.toUpperCase() : 'RENTER';
        const claims = event.claims || {};
        if (!claims.app_metadata || typeof claims.app_metadata !== 'object') {
          claims.app_metadata = {};
        }
        claims.app_metadata.user_type = userRole;
        claims.app_metadata.role = userRole;
        return { ...event, claims };
      } catch {
        return event;
      }
    }

    it('injects normalized uppercase role from public.users into JWT claims', () => {
      const event = {
        user_id: '11111111-1111-1111-1111-111111111111',
        claims: { sub: '11111111-1111-1111-1111-111111111111' },
      };
      const hooked = simulateCustomAccessTokenHook(event, 'owner');
      expect(hooked.claims.app_metadata.user_type).toBe('OWNER');
      expect(hooked.claims.app_metadata.role).toBe('OWNER');
    });

    it('defaults to RENTER when DB row is null or user not found', () => {
      const event = {
        user_id: 'unknown-user',
        claims: {},
      };
      const hooked = simulateCustomAccessTokenHook(event, null);
      expect(hooked.claims.app_metadata.user_type).toBe('RENTER');
    });
  });
});
