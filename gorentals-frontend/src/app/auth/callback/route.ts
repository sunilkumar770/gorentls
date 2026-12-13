import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getSafeRedirectPath } from '@/lib/safeRedirect';
import {
  AUTH_TOKEN_COOKIE,
  clearAuthCookies,
  getAuthCookieOptions,
} from '@/lib/auth-cookies';

function getAdminAuthClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function GET(request: Request) {
  const { searchParams, origin, host } = new URL(request.url);
  const hostHeader = request.headers.get('x-forwarded-host') || request.headers.get('host') || host;
  const code = searchParams.get('code');
  const nextParam = searchParams.get('next');
  const next = getSafeRedirectPath(nextParam);
  const isPasswordReset =
    next === '/reset-password' ||
    next.startsWith('/reset-password?') ||
    searchParams.get('flow') === 'recovery' ||
    next.includes('forgot-password');

  if (code) {
    const cookieStore = await cookies();
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

    const supabase = createServerClient(supabaseUrl, supabaseKey, {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {}
        },
      },
    });

    try {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) throw error;

      const session = data.session;
      if (session) {
        // OWASP session isolation: recovery links must NOT mint gorentals_token or hijack to /owner
        if (isPasswordReset) {
          clearAuthCookies(cookieStore, hostHeader);
          return NextResponse.redirect(new URL('/reset-password', origin));
        }

        const roleParam = searchParams.get('role');
        const targetRole = roleParam === 'OWNER' ? 'OWNER' : undefined;

        let finalAccessToken = session.access_token;
        let finalUserType = 'RENTER';

        const supabaseAdmin = getAdminAuthClient();
        const { data: { user } } = await supabase.auth.getUser();

        if (user) {
          if (targetRole === 'OWNER') {
            const { error: updateError } = await supabaseAdmin
              .from('users')
              .update({ user_type: 'OWNER' })
              .eq('id', user.id);
            if (updateError) {
              console.error('[auth/callback] Failed to update user_type to OWNER:', updateError);
            }
            finalUserType = 'OWNER';
          } else {
            const { data: dbUser } = await supabaseAdmin
              .from('users')
              .select('user_type, is_active')
              .eq('id', user.id)
              .maybeSingle();

            if (dbUser && (dbUser.is_active === false || dbUser.is_active === null)) {
              await supabase.auth.signOut();
              clearAuthCookies(cookieStore, hostHeader);
              return NextResponse.redirect(`${origin}/login?error=account_deactivated`);
            }

            if (dbUser?.user_type) {
              finalUserType = String(dbUser.user_type).replace(/^ROLE_/, '').toUpperCase();
            }
          }

          // Synchronize auth.users.app_metadata so Edge Middleware JWT claims match public.users
          const jwtRole = String(user.app_metadata?.user_type || user.app_metadata?.role || '')
            .replace(/^ROLE_/, '')
            .toUpperCase();

          if (jwtRole !== finalUserType || targetRole === 'OWNER') {
            try {
              await supabaseAdmin.auth.admin.updateUserById(user.id, {
                app_metadata: { user_type: finalUserType, role: finalUserType },
              });
              const { data: refreshedData } = await supabase.auth.refreshSession();
              if (refreshedData?.session?.access_token) {
                finalAccessToken = refreshedData.session.access_token;
              }
            } catch (syncErr) {
              console.warn('[auth/callback] Failed to sync app_metadata:', syncErr);
            }
          }
        }

        cookieStore.set(AUTH_TOKEN_COOKIE, finalAccessToken, getAuthCookieOptions(hostHeader));

        let redirectPath = next;
        if (finalUserType === 'ADMIN' || finalUserType === 'SUPER_ADMIN') {
          redirectPath = next.startsWith('/admin') ? next : '/admin';
        } else if (finalUserType === 'OWNER') {
          redirectPath = next.startsWith('/owner') || next.startsWith('/dashboard') ? next : '/owner';
        }

        return NextResponse.redirect(new URL(redirectPath, origin));
      }
    } catch (err) {
      console.error('[auth/callback] OAuth exchange error:', err);
      return NextResponse.redirect(
        `${origin}/login?error=oauth_failed&message=${encodeURIComponent(
          err instanceof Error ? err.message : 'OAuth verification failed'
        )}`
      );
    }
  }

  return NextResponse.redirect(`${origin}/login?error=no_code`);
}
