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
      persistSession: false,
    },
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

    if (!role || !['owner', 'renter', 'OWNER', 'RENTER'].includes(role)) {
      return NextResponse.json({ error: 'Invalid role' }, { status: 400 });
    }

    const userId = user.id;
    const normalizedRole = role.toUpperCase(); // 'OWNER' | 'RENTER'

    // Update public.users (single source of truth)
    const dbClient = process.env.SUPABASE_SERVICE_ROLE_KEY ? getAdminAuthClient() : supabase;
    const { error: dbError } = await dbClient
      .from('users')
      .update({
        user_type: normalizedRole,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId);

    if (dbError) {
      console.error('[switch-role] Database update failed:', dbError.message);
      return NextResponse.json({ error: dbError.message || 'Failed to update role' }, { status: 500 });
    }

    // Clear server-side cache and revalidate layout trees
    clearAuthCache();
    revalidatePath('/', 'layout');
    revalidatePath('/dashboard', 'layout');
    revalidatePath('/owner', 'layout');

    return NextResponse.json({ success: true, role: normalizedRole });
  } catch (err: any) {
    console.error('[switch-role] Unexpected route error:', err);
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}
