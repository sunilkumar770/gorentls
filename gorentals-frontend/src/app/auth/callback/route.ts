import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

export function getSafeRedirectPath(next: string | null): string {
  if (!next) return '/dashboard';
  // Must start with '/' but NOT with '//' (protocol-relative URL = external redirect)
  // Must not contain ':' before first '/' (catches http:// etc.)
  const isRelative = next.startsWith('/') && !next.startsWith('//') && !next.includes(':');
  return isRelative ? next : '/dashboard';
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const nextParam = searchParams.get('next')
  const next = getSafeRedirectPath(nextParam)

  if (code) {
    const cookieStore = await cookies()
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

    const supabase = createServerClient(
      supabaseUrl,
      supabaseKey,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll()
          },
          setAll(cookiesToSet) {
            try {
              cookiesToSet.forEach(({ name, value, options }) =>
                cookieStore.set(name, value, options)
              )
            } catch {}
          },
        },
      }
    )

    try {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code)
      if (error) throw error

      const session = data.session
      if (session) {
        const oauthRoleCookie = cookieStore.get('gorentals_oauth_role')?.value
        const roleParam = searchParams.get('role') || oauthRoleCookie
        const targetRole = roleParam === 'OWNER' ? 'OWNER' : undefined

        if (oauthRoleCookie) {
          cookieStore.set('gorentals_oauth_role', '', { maxAge: 0, path: '/' })
        }

        const googleUser = session.user
        const fullName =
          googleUser.user_metadata?.full_name ||
          googleUser.user_metadata?.name ||
          googleUser.email?.split('@')[0] ||
          'GoRentls User'

        let finalUserType: 'RENTER' | 'OWNER' = 'RENTER'
        try {
          const { syncGoogleUser } = await import('../../actions/auth')
          const syncResult = await syncGoogleUser({
            id: googleUser.id,
            email: googleUser.email!,
            full_name: fullName,
            user_type: targetRole
          })
          if (syncResult && syncResult.user_type) {
            finalUserType = syncResult.user_type as 'RENTER' | 'OWNER'
          }
        } catch (syncErr) {
          console.error('[auth/callback] Error syncing Google user to public.users:', syncErr)
          // Fallback check if sync action fails
          const { data: userData } = await supabase
            .from('users')
            .select('user_type')
            .eq('id', googleUser.id)
            .maybeSingle()
          if (userData) {
            finalUserType = userData.user_type as 'RENTER' | 'OWNER'
          }
        }

        // Refresh the session so the issued token includes the synced app_metadata
        let finalAccessToken = session.access_token
        try {
          const { data: refreshedData, error: refreshErr } = await supabase.auth.refreshSession()
          if (!refreshErr && refreshedData?.session?.access_token) {
            finalAccessToken = refreshedData.session.access_token
          }
        } catch (refreshErr) {
          console.warn('[auth/callback] Token refresh warning:', refreshErr)
        }

        // Set the gorentals_token cookie with the refreshed token containing updated claims
        cookieStore.set('gorentals_token', finalAccessToken, {
          path: '/',
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          domain: origin.includes('gorentls.com') ? 'gorentls.com' : undefined,
        })

        const isPasswordReset = next.includes('forgot-password')
        const redirectPath = (finalUserType === 'OWNER' && !isPasswordReset) ? '/owner' : next
        
        return NextResponse.redirect(new URL(redirectPath, origin))
      }
    } catch (err) {
      console.error('[auth/callback] OAuth exchange error:', err)
      return NextResponse.redirect(
        `${origin}/login?error=oauth_failed&message=${encodeURIComponent(
          err instanceof Error ? err.message : 'OAuth verification failed'
        )}`
      )
    }
  }

  // Code is missing
  return NextResponse.redirect(`${origin}/login?error=no_code`)
}
