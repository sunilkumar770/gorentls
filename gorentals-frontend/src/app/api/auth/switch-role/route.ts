import { NextResponse } from 'next/server';
import { clearAuthCache } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { createClient } from '@supabase/supabase-js';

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
    const { data: { session } } = await supabase.auth.getSession();

    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const role = body?.role as string; // 'owner' | 'renter'

    if (!['owner', 'renter'].includes(role)) {
      return NextResponse.json({ error: 'Invalid role' }, { status: 400 });
    }

    const userId = session.user.id;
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

    // 2. Update auth.users metadata for custom JWT claims
    const { error: authUpdateError } = await adminAuthClient.auth.admin.updateUserById(userId, {
      user_metadata: { user_type: dbRole },
      app_metadata: { user_type: dbRole, role: dbRole }
    });

    if (authUpdateError) {
      console.warn('[switch-role] Auth metadata update failed:', authUpdateError.message);
    }

    // 3. Clear server-side cache and revalidate layout trees
    clearAuthCache();
    revalidatePath('/dashboard', 'layout');
    revalidatePath('/owner', 'layout');

    return NextResponse.json({ success: true, role: dbRole });
  } catch (err: any) {
    console.error('[switch-role] Unexpected route error:', err);
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}
