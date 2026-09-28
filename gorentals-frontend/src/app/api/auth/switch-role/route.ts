import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { clearAuthCache } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import * as jose from 'jose';

export async function POST(req: Request) {
  try {
    const cookieStore = await cookies();
    const tokenCookie = cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;
    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');
    const bearerMatch = authHeader?.match(/^bearer\s+(.+)$/i);
    const bearerToken = bearerMatch ? bearerMatch[1].trim() : null;
    const token = bearerToken || tokenCookie;

    let userId: string | null = null;
    let userEmail: string = '';
    let userFullName: string = '';
    const adminClient = getSupabaseAdminClient();

    // 1. Authenticate via token (gorentals_token / Bearer)
    let cryptoVerifyFailed = false;
    if (token) {
      try {
        const verifiedPayload = await verifyAndParseToken(token);
        if (verifiedPayload && !isTokenExpired(verifiedPayload)) {
          userId = verifiedPayload.sub;
          userEmail = verifiedPayload.email || '';
          userFullName = verifiedPayload.fullName || '';
        } else {
          // Token was provided, but verification failed or token is expired
          cryptoVerifyFailed = true;
          console.warn('[switch-role] Token cryptographically rejected or expired');
        }
      } catch (err: any) {
        cryptoVerifyFailed = true;
        console.warn('[switch-role] Token verification exception:', err?.message || err);
      }
    }

    // 2. Fallback to Supabase auth ONLY if token verification didn't explicitly fail for forgery/expiration
    if (!userId && !cryptoVerifyFailed) {
      try {
        if (token && typeof adminClient.auth?.getUser === 'function') {
          const { data: adminAuthData, error: adminAuthErr } = await adminClient.auth.getUser(token);
          if (!adminAuthErr && adminAuthData?.user?.id) {
            userId = adminAuthData.user.id;
            userEmail = adminAuthData.user.email || '';
            userFullName = (adminAuthData.user.user_metadata?.full_name || adminAuthData.user.user_metadata?.name || '') as string;
          }
        }
      } catch (adminAuthErr) {
        console.warn('[switch-role] Admin auth getUser warning:', adminAuthErr);
      }
    }

    if (!userId && !cryptoVerifyFailed) {
      try {
        const supabase = await createServerSupabaseClient();
        const { data: { user }, error: authError } = await supabase.auth.getUser(token || undefined);
        if (!authError && user?.id) {
          userId = user.id;
          userEmail = user.email || '';
          userFullName = (user.user_metadata?.full_name || user.user_metadata?.name || '') as string;
        }
      } catch (ssrErr) {
        console.warn('[switch-role] Supabase auth lookup warning:', ssrErr);
      }
    }

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const role = body?.role as string; // 'owner' | 'renter'

    if (!role || !['owner', 'renter', 'OWNER', 'RENTER'].includes(role)) {
      return NextResponse.json({ error: 'Invalid role' }, { status: 400 });
    }

    const normalizedRole = role.toUpperCase(); // 'OWNER' | 'RENTER'

    // Fetch current user from database
    const { data: currentUser } = await adminClient
      .from('users')
      .select('user_type, email, full_name')
      .eq('id', userId)
      .maybeSingle();

    // Guard: Prevent admin accounts from accidental role demotion
    if (currentUser?.user_type === 'ADMIN' || currentUser?.user_type === 'SUPER_ADMIN') {
      return NextResponse.json({
        error: 'Administrator accounts cannot switch roles.'
      }, { status: 403 });
    }

    // Idempotent shortcut: if already active in the requested role, return success immediately
    if (currentUser?.user_type === normalizedRole) {
      return NextResponse.json({
        success: true,
        role: normalizedRole,
        userType: normalizedRole,
        token: token || undefined,
        user: {
          id: userId,
          email: currentUser.email || userEmail,
          fullName: currentUser.full_name || userFullName,
          role: normalizedRole,
          userType: normalizedRole,
        },
      });
    }

    // Guard: Prevent verified KYC-approved owners from demoting their business console to renter mode
    if (normalizedRole === 'RENTER') {
      const [profileRes, kycAppRes] = await Promise.all([
        adminClient
          .from('user_profiles')
          .select('kyc_status')
          .eq('user_id', userId)
          .maybeSingle(),
        adminClient
          .from('owner_kyc_applications')
          .select('status')
          .eq('user_id', userId)
          .maybeSingle(),
      ]);

      const isKycApproved =
        profileRes.data?.kyc_status === 'APPROVED' ||
        kycAppRes.data?.status === 'APPROVED';

      if (isKycApproved) {
        return NextResponse.json({
          error: 'Verified store owners operate dedicated business operations consoles and cannot switch to renter mode.'
        }, { status: 403 });
      }
    }

    // Update public.users (single source of truth in database)
    // PostgREST service_role caller is permitted directly via trigger update
    let updatedDbUser: any = null;
    let dbError: any = null;

    try {
      const res = await adminClient
        .from('users')
        .update({
          user_type: normalizedRole,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId)
        .select('id, email, full_name, user_type')
        .maybeSingle();

      updatedDbUser = res.data;
      dbError = res.error;
    } catch (err: any) {
      console.warn('[switch-role] adminClient update warning:', err?.message || err);
      dbError = err;
    }

    if (dbError) {
      console.error('[switch-role] Database update failed:', dbError.message);
      return NextResponse.json({ error: dbError.message || 'Failed to update role' }, { status: 500 });
    }

    if (!updatedDbUser) {
      // User row does not exist in public.users yet; upsert to ensure source of truth
      try {
        const upsertRes = await adminClient
          .from('users')
          .upsert({
            id: userId,
            email: userEmail,
            full_name: userFullName,
            user_type: normalizedRole,
            updated_at: new Date().toISOString(),
          })
          .select('id, email, full_name, user_type')
          .maybeSingle();

        updatedDbUser = upsertRes.data;
        const upsertError = upsertRes.error;

        if (upsertError) {
          console.error('[switch-role] Database upsert failed:', upsertError.message);
          return NextResponse.json({ error: upsertError.message || 'Failed to update role' }, { status: 500 });
        }
      } catch (upsertErr: any) {
        console.error('[switch-role] Database upsert exception:', upsertErr?.message || upsertErr);
        return NextResponse.json({ error: upsertErr.message || 'Failed to update role' }, { status: 500 });
      }
    }

    // Fix 2: Verify that the database actually persisted the requested role transition
    if (updatedDbUser?.user_type !== normalizedRole) {
      console.error(
        `[switch-role] Database rejected role transition for ${userId}: requested ${normalizedRole}, persisted ${updatedDbUser?.user_type}`
      );
      return NextResponse.json({
        error: `Database rejected role transition from ${currentUser?.user_type} to ${normalizedRole}. Check trigger permissions.`
      }, { status: 500 });
    }

    const finalEmail = updatedDbUser?.email || userEmail;
    const finalFullName = updatedDbUser?.full_name || userFullName;

    // Synchronize auth.users app_metadata & user_metadata so Supabase Auth recognizes new role
    try {
      await adminClient.auth.admin.updateUserById(userId, {
        app_metadata: { user_type: normalizedRole, role: normalizedRole },
        user_metadata: { user_type: normalizedRole, role: normalizedRole },
      });
    } catch (metaErr) {
      console.warn('[switch-role] Failed to sync auth.users metadata:', metaErr);
    }

    // Fix 3: Re-sign / issue new JWT token with updated role claims, failing loudly on missing secret in production
    let newToken = '';
    const jwtSecret = process.env.SUPABASE_JWT_SECRET;
    if (process.env.NODE_ENV === 'production' && !jwtSecret) {
      console.error('[switch-role] CRITICAL: SUPABASE_JWT_SECRET is missing in production environment');
      return NextResponse.json({
        error: 'Server security configuration error: SUPABASE_JWT_SECRET is required to sign role session token.'
      }, { status: 500 });
    }

    if (jwtSecret) {
      try {
        const secretKey = new TextEncoder().encode(jwtSecret);
        newToken = await new jose.SignJWT({
          sub: userId,
          email: finalEmail,
          aud: 'authenticated',
          role: 'authenticated',
          app_metadata: {
            provider: 'email',
            providers: ['email'],
            user_type: normalizedRole,
            role: normalizedRole,
          },
          user_metadata: {
            full_name: finalFullName,
            user_type: normalizedRole,
            role: normalizedRole,
          },
        })
          .setProtectedHeader({ alg: 'HS256' })
          .setIssuedAt()
          .setExpirationTime('1d')
          .sign(secretKey);
      } catch (jwtErr) {
        console.error('[switch-role] Error signing new JWT:', jwtErr);
      }
    }

    // Write updated token cookie or clear stale cookie if new token was not produced
    const isProd = process.env.NODE_ENV === 'production';
    const host = req.headers.get('host') || '';
    const domain = (isProd && host.includes('gorentls.com')) ? 'gorentls.com' : undefined;

    if (newToken) {
      cookieStore.set('gorentals_token', newToken, {
        httpOnly: true,
        secure: isProd,
        sameSite: 'lax',
        maxAge: 60 * 60 * 24, // 1 day
        path: '/',
        domain,
      });
    } else {
      cookieStore.delete('gorentals_token');
    }

    // Clear server-side cache and revalidate layout trees
    clearAuthCache();
    revalidatePath('/', 'layout');
    revalidatePath('/dashboard', 'layout');
    revalidatePath('/owner', 'layout');
    revalidatePath('/dashboard/profile', 'page');

    const response = NextResponse.json({
      success: true,
      role: normalizedRole,
      userType: normalizedRole,
      token: newToken || undefined,
      user: {
        id: userId,
        email: finalEmail,
        fullName: finalFullName,
        role: normalizedRole,
        userType: normalizedRole,
      },
    });

    if (newToken) {
      response.cookies.set('gorentals_token', newToken, {
        httpOnly: true,
        secure: isProd,
        sameSite: 'lax',
        maxAge: 60 * 60 * 24,
        path: '/',
        domain,
      });
    } else {
      response.cookies.delete('gorentals_token');
    }

    return response;
  } catch (err: any) {
    console.error('[switch-role] Unexpected route error:', err);
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}
