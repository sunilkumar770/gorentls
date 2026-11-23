import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyHybridRequestAuth } from '@/lib/auth/verifyHybridRequestAuth';

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await verifyHybridRequestAuth(req);
    if (errorResponse || !auth) {
      return errorResponse || NextResponse.json({ error: 'Unauthorized', message: 'Missing Authorization header' }, { status: 401 });
    }

    const body = await req.json();
    const { device_installation_id, expo_push_token, platform, app_version } = body;

    if (!device_installation_id || !expo_push_token || !platform) {
      return NextResponse.json(
        {
          error: 'Bad Request',
          message: 'device_installation_id, expo_push_token, and platform are required',
        },
        { status: 400 }
      );
    }

    const cleanPlatform = String(platform).toLowerCase();
    if (cleanPlatform !== 'android' && cleanPlatform !== 'ios' && cleanPlatform !== 'web') {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Platform must be android, ios, or web' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdminClient();
    const nowUtc = new Date().toISOString();

    const { error: upsertErr } = await supabase.from('user_push_devices').upsert(
      {
        device_installation_id,
        user_id: auth.user.id,
        expo_push_token,
        platform: cleanPlatform,
        app_version: app_version || '1.0.0',
        notifications_enabled: true,
        last_active_at: nowUtc,
        updated_at: nowUtc,
      },
      { onConflict: 'device_installation_id' }
    );

    if (upsertErr) {
      console.error('[register-token-api] Failed to upsert device push token:', upsertErr);
      return NextResponse.json({ error: 'Database Error', message: upsertErr.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      registered: true,
      device_installation_id,
      platform: cleanPlatform,
    });
  } catch (err: any) {
    console.error('[register-token-api] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { auth, errorResponse } = await verifyHybridRequestAuth(req);
    if (errorResponse || !auth) {
      return errorResponse || NextResponse.json({ error: 'Unauthorized', message: 'Missing Authorization header' }, { status: 401 });
    }

    const body = await req.json();
    const { device_installation_id } = body;

    if (!device_installation_id) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'device_installation_id is required' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdminClient();
    const { error: deleteErr } = await supabase
      .from('user_push_devices')
      .delete()
      .eq('device_installation_id', device_installation_id)
      .eq('user_id', auth.user.id);

    if (deleteErr) {
      console.error('[register-token-api] Failed to delete push device:', deleteErr);
      return NextResponse.json({ error: 'Database Error', message: deleteErr.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      unregistered: true,
      device_installation_id,
    });
  } catch (err: any) {
    console.error('[register-token-api] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message }, { status: 500 });
  }
}
