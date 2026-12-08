import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth/requireSession';
import type { UserRole } from '@/types';

export interface AuthenticatedOwner {
  id: string;
  email?: string;
  role?: string;
}

const OWNER_ALLOWED_ROLES: UserRole[] = ['OWNER', 'ADMIN', 'SUPER_ADMIN'];

/**
 * Validates that the incoming request is from an active authenticated owner or admin,
 * returning both the resolved owner context and any fail-closed HTTP error response (401/403).
 */
export async function requireOwnerWithError(
  req: Request | NextRequest
): Promise<{ owner: AuthenticatedOwner | null; errorResponse?: NextResponse }> {
  try {
    const { session, errorResponse } = await requireSession(req, {
      allowedRoles: OWNER_ALLOWED_ROLES,
    });

    if (!session) {
      return { owner: null, errorResponse };
    }

    return {
      owner: {
        id: session.userId,
        email: session.email,
        role: session.role,
      },
    };
  } catch (err) {
    console.error('[requireOwnerWithError] Authentication validation error:', err);
    return {
      owner: null,
      errorResponse: NextResponse.json(
        { success: false, error: 'Unauthorized', message: 'Authentication validation failed' },
        { status: 401 }
      ),
    };
  }
}

/**
 * Validates that the incoming request is from an active authenticated owner or admin.
 * Delegates to requireSession so RENTER and deactivated accounts are rejected fail-closed.
 */
export async function requireOwner(req: Request | NextRequest): Promise<AuthenticatedOwner | null> {
  const { owner } = await requireOwnerWithError(req);
  return owner;
}
