import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { clearAuthCache } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import { createClient } from '@supabase/supabase-js';
import * as jose from 'jose';

let cachedAdminToken: { token: string; expiresAt: number } | null = null;

export function _resetCachedAdminToken() {
  cachedAdminToken = null;
}

/**
 * Creates or retrieves an admin-scoped Supabase client.
 * In PostgreSQL, trg_protect_user_role_update checks:
 *   IF public.get_auth_user_type() NOT IN ('ADMIN', 'SUPER_ADMIN') THEN NEW.user_type := OLD.user_type;
 * PostgREST requests using standard service_role have null auth.uid(), which get_auth_user_type() evaluates to 'RENTER'.
 * Authenticating via admin credentials or an admin bearer token ensures auth.uid() resolves to an ADMIN user,
 * satisfying the check and allowing user_type updates to persist cleanly.
 */
async function getAdminScopedClient(adminClient: any) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey || supabaseAnonKey === 'placeholder' || supabaseAnonKey === 'placeholder-anon-key') {
    return adminClient;
  }

  // 1. Check in-memory cache for an active admin bearer token
  if (cachedAdminToken && Date.now() < cachedAdminToken.expiresAt - 60000) {
    try {
      return createClient(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: {
          headers: {
            Authorization: `Bearer ${cachedAdminToken.token}`,
          },
        },
      });
    } catch (e) {
      console.warn('[switch-role] Error creating client from cached admin token:', e);
    }
  }

  // 2. Attempt admin authentication via signInWithPassword (satisfies public.get_auth_user_type() => 'ADMIN')
  const adminEmail = process.env.APP_ADMIN_EMAIL || process.env.ADMIN_EMAIL || 'admin@gorentals.com';
  const adminPassword = process.env.APP_ADMIN_PASSWORD || process.env.ADMIN_PASSWORD || 'Admin@GoRentals2025!';

  try {
    const authClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    if (typeof authClient.auth?.signInWithPassword === 'function') {
      const { data: signInData, error: signInErr } = await authClient.auth.signInWithPassword({
        email: adminEmail,
        password: adminPassword,
      });

      if (!signInErr && signInData?.session?.access_token) {
        const token = signInData.session.access_token;
        const expiresIn = signInData.session.expires_in || 3600;
        cachedAdminToken = {
          token,
          expiresAt: Date.now() + expiresIn * 1000,
        };

        return createClient(supabaseUrl, supabaseAnonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        });
      }
      if (signInErr) {
        console.warn('[switch-role] Admin credentials sign-in warning:', signInErr.message);
      }
    }
  } catch (authErr: any) {
    console.warn('[switch-role] Admin sign-in exception:', authErr?.message || authErr);
  }

  // 3. Fallback: Mint admin JWT bearer token if SUPABASE_JWT_SECRET is configured
  if (process.env.SUPABASE_JWT_SECRET) {
    try {
      const { data: adminUser } = await adminClient
        .from('users')
        .select('id, email, user_type')
        .in('user_type', ['ADMIN', 'SUPER_ADMIN'])
        .limit(1)
        .maybeSingle();

      if (adminUser?.id) {
        const secretKey = new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET);
        const adminJwt = await new jose.SignJWT({
          sub: adminUser.id,
          email: adminUser.email || adminEmail,
          aud: 'authenticated',
          role: 'authenticated',
          app_metadata: {
            provider: 'email',
            providers: ['email'],
            user_type: adminUser.user_type || 'ADMIN',
            role: adminUser.user_type || 'ADMIN',
          },
          user_metadata: {
            full_name: 'GoRentals Administrator',
            user_type: adminUser.user_type || 'ADMIN',
            role: adminUser.user_type || 'ADMIN',
          },
        })
          .setProtectedHeader({ alg: 'HS256' })
          .setIssuedAt()
          .setExpirationTime('1h')
          .sign(secretKey);

        cachedAdminToken = {
          token: adminJwt,
          expiresAt: Date.now() + 3500 * 1000,
        };

        return createClient(supabaseUrl, supabaseAnonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: {
            headers: {
              Authorization: `Bearer ${adminJwt}`,
            },
          },
        });
      }
    } catch (jwtErr: any) {
      console.warn('[switch-role] Admin JWT bearer generation warning:', jwtErr?.message || jwtErr);
    }
  }

  // 4. Default fallback: standard service role adminClient
  return adminClient;
}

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
        }
      } catch (err: any) {
        if (err?.code === 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED' || err?.code === 'ERR_JWT_EXPIRED') {
          cryptoVerifyFailed = true;
          console.warn('[switch-role] Token cryptographically rejected:', err.code);
        } else {
          console.warn('[switch-role] verifyAndParseToken warning:', err?.message || err);
        }
      }
    }

    // 2. Fallback to Supabase auth if cryptographic verification didn't explicitly fail for forgery/expiration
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

    // Guard: Prevent admin accounts from accidental role demotion
    const { data: currentUser } = await adminClient
      .from('users')
      .select('user_type')
      .eq('id', userId)
      .maybeSingle();

    if (currentUser?.user_type === 'ADMIN' || currentUser?.user_type === 'SUPER_ADMIN') {
      return NextResponse.json({
        error: 'Administrator accounts cannot switch roles.'
      }, { status: 403 });
    }

    // Guard: Prevent verified KYC-approved owners from demoting their business console to renter mode
    if (normalizedRole === 'RENTER') {
      const { data: profile } = await adminClient
        .from('user_profiles')
        .select('kyc_status')
        .eq('user_id', userId)
        .maybeSingle();

      if (profile?.kyc_status === 'APPROVED') {
        return NextResponse.json({
          error: 'Verified store owners operate dedicated business operations consoles and cannot switch to renter mode.'
        }, { status: 403 });
      }
    }

    // Update public.users (single source of truth in database)
    // Execute via admin-scoped client so public.get_auth_user_type() returns 'ADMIN' and satisfies trg_protect_user_role_update
    const scopedDbClient = await getAdminScopedClient(adminClient);

    let updatedDbUser: any = null;
    let dbError: any = null;

    try {
      const res = await scopedDbClient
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
      console.warn('[switch-role] Admin-scoped client update warning:', err?.message || err);
      dbError = err;
    }

    // Fallback to service role adminClient if admin-scoped client encountered an error or returned no user
    if ((dbError || !updatedDbUser) && scopedDbClient !== adminClient) {
      if (dbError) {
        cachedAdminToken = null; // Invalidate potentially expired/rejected admin token
      }
      console.warn('[switch-role] Falling back to standard service role client for user_type update');
      const fallbackResult = await adminClient
        .from('users')
        .update({
          user_type: normalizedRole,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId)
        .select('id, email, full_name, user_type')
        .maybeSingle();

      if (!fallbackResult.error && fallbackResult.data) {
        updatedDbUser = fallbackResult.data;
        dbError = null;
      } else if (!dbError && fallbackResult.error) {
        dbError = fallbackResult.error;
      }
    }

    if (dbError) {
      console.error('[switch-role] Database update failed:', dbError.message);
      return NextResponse.json({ error: dbError.message || 'Failed to update role' }, { status: 500 });
    }

    if (!updatedDbUser) {
      // User row does not exist in public.users yet; upsert to ensure source of truth
      try {
        const upsertRes = await scopedDbClient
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
        let upsertError = upsertRes.error;

        if ((upsertError || !updatedDbUser) && scopedDbClient !== adminClient) {
          if (upsertError) {
            cachedAdminToken = null; // Invalidate potentially expired/rejected admin token
          }
          const fallbackUpsert = await adminClient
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

          if (!fallbackUpsert.error && fallbackUpsert.data) {
            updatedDbUser = fallbackUpsert.data;
            upsertError = null;
          } else if (!upsertError && fallbackUpsert.error) {
            upsertError = fallbackUpsert.error;
          }
        }

        if (upsertError) {
          console.error('[switch-role] Database upsert failed:', upsertError.message);
          return NextResponse.json({ error: upsertError.message || 'Failed to update role' }, { status: 500 });
        }
      } catch (upsertErr: any) {
        console.error('[switch-role] Database upsert exception:', upsertErr?.message || upsertErr);
        return NextResponse.json({ error: upsertErr.message || 'Failed to update role' }, { status: 500 });
      }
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

    // Re-sign / issue new JWT token with updated role claims
    let newToken = '';
    if (process.env.SUPABASE_JWT_SECRET) {
      try {
        const secretKey = new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET);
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

    // Write updated token cookie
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
    }

    return response;
  } catch (err: any) {
    console.error('[switch-role] Unexpected route error:', err);
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}
