import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyAndParseToken, isTokenExpired, type UserJWT } from '@/utils/jwt';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import type { UserRole } from '@/types';

export interface SessionContext {
  userId: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  token?: string;
  authMethod?: 'BEARER' | 'COOKIE';
}

export interface RequireSessionOptions {
  allowedRoles?: UserRole[];
}

export interface RequireSessionResult {
  session: SessionContext | null;
  errorResponse?: NextResponse;
}

const VALID_ROLES = new Set<UserRole>(['RENTER', 'OWNER', 'ADMIN', 'SUPER_ADMIN']);

export function normalizeUserRole(rawRole?: string | null): UserRole {
  const clean = (rawRole || '').replace(/^ROLE_/, '').toUpperCase().trim() as UserRole;
  return VALID_ROLES.has(clean) ? clean : 'RENTER';
}

function extractCookieTokenFromHeader(cookieHeader: string): string | undefined {
  const cookieMap = new Map<string, string>();
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!rawValue) continue;
    try {
      cookieMap.set(name, decodeURIComponent(rawValue));
    } catch {
      cookieMap.set(name, rawValue);
    }
  }
  return cookieMap.get('gorentals_token') || cookieMap.get('token');
}

async function extractRequestToken(
  req: Request | NextRequest
): Promise<{ token?: string; authMethod?: 'BEARER' | 'COOKIE' }> {
  const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (bearer) {
      return { token: bearer, authMethod: 'BEARER' };
    }
  }

  let cookieToken: string | undefined;
  if ('cookies' in req && typeof (req as NextRequest).cookies?.get === 'function') {
    cookieToken =
      (req as NextRequest).cookies.get('gorentals_token')?.value ||
      (req as NextRequest).cookies.get('token')?.value;
  }

  if (!cookieToken) {
    const cookieHeader = req.headers.get('cookie');
    if (cookieHeader) {
      cookieToken = extractCookieTokenFromHeader(cookieHeader);
    }
  }

  if (!cookieToken) {
    try {
      const cookieStore = await cookies();
      cookieToken =
        cookieStore.get('gorentals_token')?.value ||
        cookieStore.get('token')?.value;
    } catch {
      // cookies() may throw outside Next.js request context
    }
  }

  if (cookieToken) {
    return { token: cookieToken, authMethod: 'COOKIE' };
  }

  return {};
}

function unauthorized(message: string): RequireSessionResult {
  return {
    session: null,
    errorResponse: NextResponse.json(
      { success: false, error: 'Unauthorized', message },
      { status: 401 }
    ),
  };
}

function forbidden(message: string): RequireSessionResult {
  return {
    session: null,
    errorResponse: NextResponse.json(
      { success: false, error: 'Forbidden', message },
      { status: 403 }
    ),
  };
}

/**
 * Verifies the incoming request's JWT (Authorization Bearer or session cookie)
 * and always validates the authoritative user record and active status in public.users.
 */
export async function requireSession(
  req: Request | NextRequest,
  options?: RequireSessionOptions
): Promise<RequireSessionResult> {
  const { token, authMethod } = await extractRequestToken(req);

  let resolvedUserId: string | null = null;
  let resolvedEmail = '';
  let resolvedMethod: 'BEARER' | 'COOKIE' | undefined = authMethod;

  if (token) {
    let claims: UserJWT | null = null;
    try {
      claims = await verifyAndParseToken(token);
    } catch (err) {
      console.error('[requireSession] Token verification error:', err);
      return unauthorized('Invalid authentication token');
    }

    if (!claims || !claims.sub || isTokenExpired(claims)) {
      return unauthorized('Invalid, malformed, or expired authentication token');
    }
    resolvedUserId = claims.sub;
    resolvedEmail = claims.email || '';
  } else {
    try {
      const { resolveServerAuthSession } = await import('@/lib/auth');
      const ssrSession = await resolveServerAuthSession();
      if (ssrSession?.userId) {
        resolvedUserId = ssrSession.userId;
        resolvedEmail = ssrSession.email || '';
        resolvedMethod = 'COOKIE';
      }
    } catch {
      // ignore cookie context failure
    }
  }

  if (!resolvedUserId) {
    return unauthorized('Missing Authorization header or session cookie');
  }

  let dbUser: {
    id: string;
    email?: string | null;
    user_type?: string | null;
    is_active?: boolean | null;
  } | null = null;

  try {
    const supabaseAdmin = getSupabaseAdminClient();
    const { data, error } = await supabaseAdmin
      .from('users')
      .select('id, email, user_type, is_active')
      .eq('id', resolvedUserId)
      .maybeSingle();

    if (error || !data) {
      return unauthorized('Authenticated user record not found');
    }

    dbUser = data;
  } catch (err) {
    console.error('[requireSession] Database user lookup failed:', err);
    return unauthorized('Session verification failed');
  }

  if (dbUser.is_active === false) {
    return forbidden('Account has been deactivated. Please contact support.');
  }

  const role = normalizeUserRole(dbUser.user_type);

  if (options?.allowedRoles && options.allowedRoles.length > 0) {
    if (!options.allowedRoles.includes(role)) {
      return forbidden(`Access denied. Requires one of: [${options.allowedRoles.join(', ')}]`);
    }
  }

  return {
    session: {
      userId: String(dbUser.id),
      email: dbUser.email || resolvedEmail,
      role,
      isActive: true,
      token,
      authMethod: resolvedMethod,
    },
  };
}
