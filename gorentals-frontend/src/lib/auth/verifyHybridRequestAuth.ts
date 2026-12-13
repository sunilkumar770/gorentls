/**
 * GoRentls Hybrid Request Authenticator
 * File: src/lib/auth/verifyHybridRequestAuth.ts
 *
 * Supports dual-mode authentication:
 * 1. Mobile Client: Authorization: Bearer <jwt> header
 * 2. Web Client: HTTP-only / SameSite cookies (gorentals_token / token / @supabase/ssr)
 *
 * Security Invariant (RT-01):
 * Never trust user_metadata for role authorization. Roles are strictly resolved
 * from app_metadata.role or authoritative PostgreSQL database records.
 */

import { NextRequest, NextResponse } from 'next/server';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { UserRole } from '@/types';

export interface VerifiedHybridAuth {
  user: {
    id: string;
    email: string;
    fullName?: string;
  };
  role: UserRole;
  token: string;
  authMethod: 'BEARER' | 'COOKIE';
}

export interface HybridAuthError {
  error: string;
  message: string;
  status: number;
}

/**
 * Extracts the user's role strictly from server-controlled metadata or DB records.
 * Explicitly rejects and ignores user_metadata.role to prevent client privilege escalation.
 */
export function extractSafeVerifiedRole(claims: any, dbUserRole?: string): UserRole {
  // 1. Authoritative DB role if fetched directly
  if (dbUserRole && typeof dbUserRole === 'string') {
    const cleanDb = dbUserRole.replace(/^ROLE_/, '').toUpperCase();
    if (cleanDb === 'ADMIN' || cleanDb === 'SUPER_ADMIN' || cleanDb === 'OWNER' || cleanDb === 'RENTER') {
      return cleanDb as UserRole;
    }
  }

  // 2. Server-controlled app_metadata in JWT
  const appRole = claims?.app_metadata?.role || claims?.app_metadata?.user_type;
  if (appRole && typeof appRole === 'string') {
    const cleanApp = appRole.replace(/^ROLE_/, '').toUpperCase();
    if (cleanApp === 'ADMIN' || cleanApp === 'SUPER_ADMIN' || cleanApp === 'OWNER' || cleanApp === 'RENTER') {
      return cleanApp as UserRole;
    }
  }

  // 3. Claims role (sanitized from app_metadata in parseToken)
  if (claims?.role && claims.role !== 'authenticated' && claims.role !== 'anon') {
    const cleanRole = String(claims.role).replace(/^ROLE_/, '').toUpperCase();
    if (cleanRole === 'ADMIN' || cleanRole === 'SUPER_ADMIN' || cleanRole === 'OWNER' || cleanRole === 'RENTER') {
      return cleanRole as UserRole;
    }
  }

  // Fallback default for authenticated users
  return 'RENTER';
}

/**
 * Parses and verifies the request authentication from either Authorization Bearer or Cookies.
 */
export async function verifyHybridRequestAuth(
  req: Request | NextRequest,
  options?: {
    allowedRoles?: UserRole[];
  }
): Promise<{ auth: VerifiedHybridAuth | null; errorResponse: NextResponse | null }> {
  let token: string | null = null;
  let authMethod: 'BEARER' | 'COOKIE' = 'BEARER';

  // 1. Check Authorization header
  const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
    authMethod = 'BEARER';
  }

function extractExactCookieToken(cookieHeader: string, cookieName: string): string | null {
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const name = trimmed.slice(0, eqIdx).trim();
    if (name === cookieName) {
      const rawVal = trimmed.slice(eqIdx + 1).trim();
      if (!rawVal) return null;
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return null;
      }
    }
  }
  return null;
}

  // 2. Fall back to cookies if no Bearer header
  if (!token) {
    if ('cookies' in req && typeof (req as NextRequest).cookies?.get === 'function') {
      token =
        (req as NextRequest).cookies.get('gorentals_token')?.value ||
        (req as NextRequest).cookies.get('token')?.value ||
        null;
    } else {
      const cookieHeader = req.headers.get('cookie') || '';
      token =
        extractExactCookieToken(cookieHeader, 'gorentals_token') ||
        extractExactCookieToken(cookieHeader, 'token');
    }
    if (token) {
      authMethod = 'COOKIE';
    }
  }

  // 3. Fall back to @supabase/ssr session if no Bearer or gorentals_token cookie found
  let claims: any = null;
  if (!token) {
    try {
      const { resolveServerAuthSession } = await import('@/lib/auth');
      const ssrSession = await resolveServerAuthSession();
      if (ssrSession?.userId) {
        authMethod = 'COOKIE';
        token = ssrSession.token || '';
        claims = {
          sub: ssrSession.userId,
          email: ssrSession.email || '',
          fullName: ssrSession.verifiedPayload?.fullName || '',
        };
      }
    } catch {
      // Outside Next request scope in unit tests
    }
  }

  if (!token && !claims) {
    return {
      auth: null,
      errorResponse: NextResponse.json(
        { error: 'Unauthorized', message: 'Missing Authorization header or session cookie' },
        { status: 401 }
      ),
    };
  }

  // 4. Cryptographically verify JWT token
  try {
    if (!claims) {
      claims = await verifyAndParseToken(token as string);
    }
    if (!claims || !claims.sub || (!token ? false : isTokenExpired(claims))) {
      return {
        auth: null,
        errorResponse: NextResponse.json(
          { error: 'Unauthorized', message: 'Invalid, malformed, or expired authentication token' },
          { status: 401 }
        ),
      };
    }

    // 5. Query user role from public.users to ensure freshness & prevent revoked access (fail-closed)
    let dbUserRole: string | undefined;
    let dbFullName = '';
    try {
      const supabaseAdmin = getSupabaseAdminClient();
      const { data: dbUser, error: dbErr } = await supabaseAdmin
        .from('users')
        .select('user_type, full_name, is_active')
        .eq('id', claims.sub)
        .maybeSingle();

      if (dbErr || !dbUser) {
        return {
          auth: null,
          errorResponse: NextResponse.json(
            { error: 'Forbidden', message: 'User account not found or verification failed.' },
            { status: 403 }
          ),
        };
      }

      if (dbUser.is_active === false || dbUser.is_active === null) {
        return {
          auth: null,
          errorResponse: NextResponse.json(
            { error: 'Forbidden', message: 'Account has been deactivated. Please contact support.' },
            { status: 403 }
          ),
        };
      }
      dbUserRole = dbUser.user_type;
      dbFullName = dbUser.full_name || '';
    } catch (dbCheckErr) {
      console.error('[verifyHybridRequestAuth] Database verification error (failing closed):', dbCheckErr);
      return {
        auth: null,
        errorResponse: NextResponse.json(
          { error: 'Forbidden', message: 'Account verification failed.' },
          { status: 403 }
        ),
      };
    }

    const verifiedRole = extractSafeVerifiedRole(claims, dbUserRole);

    // 6. Check role authorization if restricted
    if (options?.allowedRoles && options.allowedRoles.length > 0) {
      if (!options.allowedRoles.includes(verifiedRole)) {
        return {
          auth: null,
          errorResponse: NextResponse.json(
            {
              error: 'Forbidden',
              message: `Access denied. Requires one of: [${options.allowedRoles.join(', ')}]`,
            },
            { status: 403 }
          ),
        };
      }
    }

    return {
      auth: {
        user: {
          id: claims.sub,
          email: claims.email || '',
          fullName: claims.fullName || dbFullName || '',
        },
        role: verifiedRole,
        token: token || '',
        authMethod,
      },
      errorResponse: null,
    };
  } catch (err: any) {
    console.error('[verifyHybridRequestAuth] Authentication verification failed:', err.message);
    return {
      auth: null,
      errorResponse: NextResponse.json(
        { error: 'Unauthorized', message: 'Token cryptographic verification failed' },
        { status: 401 }
      ),
    };
  }
}
