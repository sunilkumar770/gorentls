import { NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';

export interface AuthenticatedOwner {
  id: string;
  email?: string;
  role?: string;
}

/**
 * Validates that the incoming request is from an authenticated owner or user.
 * Supports Bearer token headers, cookie-based sessions, and pre-validated proxy headers.
 */
export async function requireOwner(req: Request | NextRequest): Promise<AuthenticatedOwner | null> {
  try {
    // 1. Check Authorization header
    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');
    let token: string | undefined;

    if (authHeader?.startsWith('Bearer ')) {
      token = authHeader.substring(7).trim();
    }

    // 2. Check cookies if token not in Authorization header
    if (!token) {
      if ('cookies' in req && typeof (req as NextRequest).cookies?.get === 'function') {
        token = (req as NextRequest).cookies.get('gorentals_token')?.value || (req as NextRequest).cookies.get('token')?.value;
      }
    }

    if (!token) {
      try {
        const cookieStore = await cookies();
        token = cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;
      } catch {
        // cookies() may throw outside Next.js request context
      }
    }

    // 3. Verify JWT cryptographically
    if (token) {
      const payload = await verifyAndParseToken(token);
      if (payload && !isTokenExpired(payload) && payload.sub) {
        return {
          id: payload.sub,
          email: payload.email,
          role: payload.role,
        };
      }
    }

    // 4. Fallback to header injected by verified middleware proxy
    const headerUserId = req.headers.get('x-user-id');
    if (headerUserId) {
      return {
        id: headerUserId,
        role: req.headers.get('x-user-role') || undefined,
      };
    }

    return null;
  } catch (err) {
    console.error('[requireOwner] Authentication validation error:', err);
    return null;
  }
}
