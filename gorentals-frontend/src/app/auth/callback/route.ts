import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

export function getSafeRedirectPath(next: string | null): string {
  if (!next) return '/dashboard';
  // Must start with '/' but NOT with '//' (protocol-relative URL = external redirect)
  // Must not contain ':' before first '/' (catches http:// etc.)
  const isRelative = next.startsWith('/') && !next.startsWith('//') && !next.includes(':');
  return isRelative ? next : '/dashboard';
}

function getAdminAuthClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  })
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
        // Read role strictly from URL query parameter — no cookie fallback
        const roleParam = searchParams.get('role')
        const targetRole = roleParam === 'OWNER' ? 'OWNER' : undefined

        let finalAccessToken = session.access_token
        let finalUserType = 'RENTER'

        const supabaseAdmin = getAdminAuthClient()

        // Apply role correction immediately after session exchange
        if (targetRole === 'OWNER') {
          const { data: { user } } = await supabase.auth.getUser()
          if (user) {
            const { error: updateError } = await supabaseAdmin
              .from('users')
              .update({ user_type: 'OWNER' })
              .eq('id', user.id)
            if (updateError) {
              console.error('[auth/callback] Failed to update user_type to OWNER in public.users:', updateError)
            }

            // Force a fresh JWT so the hook re-reads the corrected role immediately
            const { data: refreshedData } = await supabase.auth.refreshSession()
            if (refreshedData?.session?.access_token) {
              finalAccessToken = refreshedData.session.access_token
            }
            finalUserType = 'OWNER'
          }
        } else {
          // Check DB user_type to ensure existing owners are routed to /owner
          const { data: { user } } = await supabase.auth.getUser()
          if (user) {
            const { data: dbUser } = await supabaseAdmin
              .from('users')
              .select('user_type')
              .eq('id', user.id)
              .maybeSingle()
            if (dbUser?.user_type) {
              finalUserType = dbUser.user_type
            }
          }
        }

        // Set the gorentals_token cookie with the refreshed token containing updated claims
        cookieStore.set('gorentals_token', finalAccessToken, {
          path: '/',
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          domain: origin.includes('gorentls.com') ? 'gorentls.com' : undefined,
        })

        const isPasswordReset = next.includes('forgot-password')
        const redirectPath = (finalUserType === 'OWNER' && !isPasswordReset)
          ? (next.startsWith('/owner') ? next : '/owner')
          : next
        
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
