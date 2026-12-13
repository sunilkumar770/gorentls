// src/lib/compliance/server-auth.ts
// Strict server-side authenticated identity & owner resolution helper.
// Master Directive: Never trust owner_id, category, verification status, approval,
// or payment model sent by the browser. Resolve identity strictly from auth.uid().

import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { checkRateLimit } from '@/utils/rateLimiter';

export interface AuthenticatedOwnerContext {
  userId: string;
  userEmail?: string;
  ownerId: string;
  ownerAccount: {
    id: string;
    user_id: string;
    legal_name: string;
    trade_name: string | null;
    legal_entity_type: string;
    onboarding_status: string;
    marketplace_status: string;
    phone: string | null;
    email: string | null;
  };
}

/**
 * Enforces rate limiting on owner onboarding routes using Supabase-backed distributed rate limiter.
 */
export async function enforceOnboardingRateLimit(
  req: NextRequest,
  userId?: string
): Promise<NextResponse | null> {
  try {
    const forwarded = req.headers.get('x-forwarded-for');
    const ip = (forwarded ? forwarded.split(',')[0].trim() : null) ||
               req.headers.get('x-real-ip') ||
               '127.0.0.1';
    const pathname = req.nextUrl?.pathname || '/api/owner/onboarding';

    const result = await checkRateLimit(ip, userId, pathname);

    if (result.isBlocked) {
      return NextResponse.json(
        {
          success: false,
          error: 'Too many requests. Rate limit exceeded. Please try again later.',
          retryAfter: result.retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            'Retry-After': String(result.retryAfterSeconds || 60),
          },
        }
      );
    }
  } catch (err) {
    console.warn('[enforceOnboardingRateLimit] Rate limiter check warning:', err);
    // Fail-open for non-critical rate limiter internal failures
  }

  return null;
}

/**
 * Resolves authenticated session user and authoritative owner_accounts record.
 * Never trusts any client-provided owner_id or user_id in the request body/params.
 */
export async function resolveAuthenticatedOwner(
  req: NextRequest
): Promise<{ context: AuthenticatedOwnerContext | null; errorResponse: NextResponse | null }> {
  // 1. Enforce rate limiting before processing
  const rateLimitResponse = await enforceOnboardingRateLimit(req);
  if (rateLimitResponse) {
    return { context: null, errorResponse: rateLimitResponse };
  }

  // 2. Extract token from Authorization header or cookies
  let token: string | null = null;
  const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');
  if (authHeader?.toLowerCase().startsWith('bearer ')) {
    token = authHeader.substring(7).trim();
  }

  if (!token) {
    try {
      const cookieStore = await cookies();
      token = cookieStore?.get('gorentals_token')?.value || cookieStore?.get('token')?.value || null;
    } catch {
      // In certain test harnesses, cookies() may not be initialized
    }
    if (!token && typeof req.cookies?.get === 'function') {
      token = req.cookies.get('gorentals_token')?.value || req.cookies.get('token')?.value || null;
    }
  }

  let userId: string | null = null;
  let userEmail: string | undefined;

  // 3. Cryptographically verify JWT
  if (token) {
    try {
      const payload = await verifyAndParseToken(token);
      if (payload && !isTokenExpired(payload) && payload.sub) {
        userId = payload.sub;
        userEmail = payload.email;
      }
    } catch {
      // Token invalid or expired
    }
  }

  // 4. Strict Cryptographic Identity Enforcement
  // Derive identity strictly from verified session/JWT, falling back to @supabase/ssr session cookies.
  // Never trust client-supplied or proxy x-user-id / x-user-role headers.
  if (!userId) {
    try {
      const { resolveServerAuthSession } = await import('@/lib/auth');
      const ssrSession = await resolveServerAuthSession();
      if (ssrSession?.userId) {
        userId = ssrSession.userId;
        userEmail = ssrSession.email;
      }
    } catch {
      // Outside Next request scope in unit tests
    }
  }

  if (!userId) {
    return {
      context: null,
      errorResponse: NextResponse.json(
        { success: false, error: 'Unauthorized: Valid authenticated session required' },
        { status: 401 }
      ),
    };
  }

  // 4b. Enforce user-scoped rate limiting once identity is established
  const userRateLimitResponse = await enforceOnboardingRateLimit(req, userId);
  if (userRateLimitResponse) {
    return { context: null, errorResponse: userRateLimitResponse };
  }

  // 5. Query authoritative user status and owner_accounts record using admin client
  const adminClient = getSupabaseAdminClient();

  try {
    const { data: dbUser, error: userErr } = await adminClient
      .from('users')
      .select('user_type, is_active')
      .eq('id', userId)
      .maybeSingle();

    if (userErr || !dbUser || dbUser.is_active === false || dbUser.is_active === null) {
      return {
        context: null,
        errorResponse: NextResponse.json(
          { success: false, error: 'Forbidden: User account is deactivated or unavailable' },
          { status: 403 }
        ),
      };
    }

    const { data: existingOwner, error: ownerError } = await adminClient
      .from('owner_accounts')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (ownerError) {
      console.error('[resolveAuthenticatedOwner] Database query error:', ownerError);
      return {
        context: null,
        errorResponse: NextResponse.json(
          { success: false, error: 'Internal server error while resolving owner account' },
          { status: 500 }
        ),
      };
    }

    if (existingOwner) {
      return {
        context: {
          userId,
          userEmail: userEmail || existingOwner.email,
          ownerId: existingOwner.id,
          ownerAccount: existingOwner,
        },
        errorResponse: null,
      };
    }

    // Auto-create initial draft owner_accounts record if it does not exist yet
    let legalName = 'Owner';
    let phone: string | null = null;
    let email: string | null = userEmail || null;

    try {
      const { data: userRecord } = await adminClient
        .from('users')
        .select('full_name, phone, email')
        .eq('id', userId)
        .maybeSingle();

      if (userRecord) {
        legalName = userRecord.full_name || legalName;
        phone = userRecord.phone || null;
        email = userRecord.email || email;
      }
    } catch {
      // Ignore user lookup error
    }

    const { data: newOwner, error: insertError } = await adminClient
      .from('owner_accounts')
      .insert({
        user_id: userId,
        legal_name: legalName,
        legal_entity_type: 'INDIVIDUAL',
        onboarding_status: 'DRAFT',
        marketplace_status: 'REVIEW_REQUIRED',
        phone,
        email,
      })
      .select('*')
      .single();

    if (insertError) {
      console.error('[resolveAuthenticatedOwner] Failed to initialize owner_account:', insertError);
      return {
        context: null,
        errorResponse: NextResponse.json(
          { success: false, error: 'Failed to initialize owner account record' },
          { status: 500 }
        ),
      };
    }

    return {
      context: {
        userId,
        userEmail: email || undefined,
        ownerId: newOwner.id,
        ownerAccount: newOwner,
      },
      errorResponse: null,
    };
  } catch (err: any) {
    console.error('[resolveAuthenticatedOwner] Unexpected exception:', err);
    return {
      context: null,
      errorResponse: NextResponse.json(
        { success: false, error: 'Authentication service error' },
        { status: 500 }
      ),
    };
  }
}

export interface AuthenticatedAdminContext {
  userId: string;
  userEmail?: string;
  role: string;
}

/**
 * Resolves authenticated admin identity.
 * Validates session user, checks admin claims in JWT or database, and rejects non-admin callers with 401 or 403.
 * Identity is derived strictly from cryptographically verified tokens/sessions.
 */
export async function resolveAuthenticatedAdmin(
  req: NextRequest
): Promise<{ context: AuthenticatedAdminContext | null; errorResponse: NextResponse | null }> {
  // 1. Enforce rate limiting before processing
  const rateLimitResponse = await enforceOnboardingRateLimit(req);
  if (rateLimitResponse) {
    return { context: null, errorResponse: rateLimitResponse };
  }

  // 2. Extract token from Authorization header or cookies
  let token: string | null = null;
  const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');
  if (authHeader?.toLowerCase().startsWith('bearer ')) {
    token = authHeader.substring(7).trim();
  }

  if (!token) {
    try {
      const cookieStore = await cookies();
      token = cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value || null;
    } catch {
      token = req.cookies.get('gorentals_token')?.value || req.cookies.get('token')?.value || null;
    }
  }

  let userId: string | null = null;
  let userEmail: string | undefined;
  let userRole: string | null = null;

  // 3. Cryptographically verify JWT
  if (token) {
    try {
      const payload = await verifyAndParseToken(token);
      if (payload && !isTokenExpired(payload) && payload.sub) {
        userId = payload.sub;
        userEmail = payload.email;
        const rawPayload = payload as any;
        userRole = (
          rawPayload.app_metadata?.role ||
          rawPayload.app_metadata?.user_type ||
          (rawPayload.role && rawPayload.role !== 'authenticated' && rawPayload.role !== 'anon' ? rawPayload.role : '')
        )
          .replace(/^ROLE_/, '')
          .toUpperCase();
      }
    } catch {
      // Invalid/expired token
    }
  }

  // 4. Strict Cryptographic Identity Enforcement
  // Derive identity strictly from verified session/JWT, falling back to @supabase/ssr session cookies.
  // Never trust client-supplied or proxy x-user-id / x-user-role headers.
  if (!userId) {
    try {
      const { resolveServerAuthSession } = await import('@/lib/auth');
      const ssrSession = await resolveServerAuthSession();
      if (ssrSession?.userId) {
        userId = ssrSession.userId;
        userEmail = ssrSession.email;
      }
    } catch {
      // Outside Next request scope in unit tests
    }
  }

  if (!userId) {
    return {
      context: null,
      errorResponse: NextResponse.json(
        { success: false, error: 'Unauthorized: Valid authenticated session required' },
        { status: 401 }
      ),
    };
  }

  // 5. Verify admin status and active account state strictly against database records (fail-closed)
  let isAdmin = false;

  const adminClient = getSupabaseAdminClient();
  try {
    // Check users table (authoritative ground truth)
    const { data: dbUser, error: userErr } = await adminClient
      .from('users')
      .select('id, user_type, email, is_active')
      .eq('id', userId)
      .maybeSingle();

    if (userErr) {
      console.error('[resolveAuthenticatedAdmin] Database user lookup error:', userErr);
      return {
        context: null,
        errorResponse: NextResponse.json(
          { success: false, error: 'Forbidden: Administrative verification failed' },
          { status: 403 }
        ),
      };
    }

    if (dbUser) {
      // Fail closed if account is suspended, soft-deleted, or uninitialized
      if (dbUser.is_active === false || dbUser.is_active === null) {
        return {
          context: null,
          errorResponse: NextResponse.json(
            { success: false, error: 'Forbidden: Administrative account is deactivated' },
            { status: 403 }
          ),
        };
      }

      if (dbUser.user_type) {
        const dbRole = dbUser.user_type.replace(/^ROLE_/, '').toUpperCase();
        if (dbRole === 'ADMIN' || dbRole === 'SUPER_ADMIN') {
          isAdmin = true;
          userRole = dbRole;
          userEmail = dbUser.email || userEmail;
        } else {
          isAdmin = false;
        }
      } else {
        isAdmin = false;
      }
    } else {
      // Fallback only to authoritative admin_users table (never stale JWT claims)
      const { data: dbAdmin } = await adminClient
        .from('admin_users')
        .select('role')
        .eq('user_id', userId)
        .maybeSingle();

      if (
        dbAdmin?.role &&
        (dbAdmin.role.toUpperCase() === 'ADMIN' ||
          dbAdmin.role.toUpperCase() === 'SUPER_ADMIN')
      ) {
        isAdmin = true;
        userRole = dbAdmin.role.toUpperCase();
      }
    }
  } catch (dbErr) {
    console.error('[resolveAuthenticatedAdmin] Database role check error:', dbErr);
    isAdmin = false;
  }

  if (!isAdmin) {
    return {
      context: null,
      errorResponse: NextResponse.json(
        { success: false, error: 'Forbidden: Administrative credentials required' },
        { status: 403 }
      ),
    };
  }

  return {
    context: {
      userId,
      userEmail,
      role: userRole || 'ADMIN',
    },
    errorResponse: null,
  };
}
