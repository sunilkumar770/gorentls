import { cookies } from 'next/headers';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';

export type SessionErrorCode = 'SESSION_EXPIRED' | 'PERMISSION_DENIED';

export async function verifyActiveSession(): Promise<
  | { ok: true; userId: string; role: string; token: string }
  | { ok: false; error: SessionErrorCode; message: string }
> {
  const cookieStore = await cookies();
  const token =
    cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;

  if (!token) {
    return {
      ok: false,
      error: 'SESSION_EXPIRED',
      message: 'Your session has expired. Please sign in again.',
    };
  }

  let claims: any = null;
  try {
    claims = await verifyAndParseToken(token);
  } catch {
    claims = null;
  }
  if (!claims || !claims.sub || isTokenExpired(claims)) {
    return {
      ok: false,
      error: 'SESSION_EXPIRED',
      message: 'Your session has expired. Please sign in again.',
    };
  }

  let effectiveRole = String(claims.role || '').replace(/^ROLE_/, '').toUpperCase();

  try {
    const adminClient = getSupabaseAdminClient();
    const { data: dbUser, error: dbErr } = await adminClient
      .from('users')
      .select('id, user_type, is_active')
      .eq('id', claims.sub)
      .maybeSingle();

    if (dbErr) {
      return {
        ok: false,
        error: 'PERMISSION_DENIED',
        message: 'Unable to verify active account status.',
      };
    }

    if (!dbUser || dbUser.is_active === false || dbUser.is_active === null) {
      return {
        ok: false,
        error: 'PERMISSION_DENIED',
        message: 'Your account is deactivated or unavailable.',
      };
    }

    if (dbUser.user_type) {
      effectiveRole = String(dbUser.user_type).replace(/^ROLE_/, '').toUpperCase();
    }
  } catch {
    return {
      ok: false,
      error: 'PERMISSION_DENIED',
      message: 'Unable to verify active session.',
    };
  }

  return { ok: true, userId: claims.sub, role: effectiveRole, token };
}

export function isValidUUID(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}
