import { NextResponse } from 'next/server';
import { clearAuthCache } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

function getAdminAuthClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });
}

export async function POST(req: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const role = body?.role as string; // 'owner' | 'renter'

    if (!['owner', 'renter'].includes(role)) {
      return NextResponse.json({ error: 'Invalid role' }, { status: 400 });
    }

    const userId = user.id;
    const dbRole = role.toUpperCase(); // 'OWNER' | 'RENTER'
    const adminAuthClient = getAdminAuthClient();

    // 1. Update public.users
    const { error: dbError } = await adminAuthClient
      .from('users')
      .update({
        user_type: dbRole,
        updated_at: new Date().toISOString()
      })
      .eq('id', userId);

    if (dbError) {
      console.error('[switch-role] Database update failed:', dbError.message);
      return NextResponse.json({ error: dbError.message }, { status: 500 });
    }

    // 2. Update auth.users app_metadata for custom JWT claims (never user_metadata for auth)
    const { error: authUpdateError } = await adminAuthClient.auth.admin.updateUserById(userId, {
      app_metadata: { user_type: dbRole, role: dbRole }
    });

    if (authUpdateError) {
      console.warn('[switch-role] Auth metadata update failed:', authUpdateError.message);
    }

    // 3. Refresh user session so that next token contains the updated app_metadata
    const cookieStore = await cookies();
    let newToken: string | undefined;
    try {
      const { data: refreshData, error: refreshErr } = await supabase.auth.refreshSession();
      if (!refreshErr && refreshData?.session?.access_token) {
        newToken = refreshData.session.access_token;
        cookieStore.set('gorentals_token', newToken, {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          maxAge: 60 * 60 * 24, // 1 day
          path: '/',
          domain: process.env.NODE_ENV === 'production' ? 'gorentls.com' : undefined,
        });
      }
    } catch (refreshCatch) {
      console.warn('[switch-role] Session refresh failed:', refreshCatch);
    }

    // 4. Clear server-side cache and revalidate layout trees
    clearAuthCache();
    revalidatePath('/', 'layout');
    revalidatePath('/dashboard', 'layout');
    revalidatePath('/owner', 'layout');

    return NextResponse.json({ success: true, role: dbRole, accessToken: newToken });
  } catch (err: any) {
    console.error('[switch-role] Unexpected route error:', err);
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}
