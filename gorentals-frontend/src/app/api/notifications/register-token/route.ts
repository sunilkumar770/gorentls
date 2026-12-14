import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { requireSession } from '@/lib/auth/requireSession';

const RegisterTokenSchema = z.object({
  device_installation_id: z.string().trim().min(1, 'device_installation_id is required'),
  expo_push_token: z.string().trim().min(1, 'expo_push_token is required'),
  platform: z
    .string()
    .trim()
    .transform((v) => v.toLowerCase())
    .pipe(z.enum(['android', 'ios', 'web'])),
  app_version: z.string().trim().optional(),
});

const UnregisterTokenSchema = z.object({
  device_installation_id: z.string().trim().min(1, 'device_installation_id is required'),
});

export async function POST(req: Request) {
  try {
    const { session, errorResponse } = await requireSession(req);
    if (errorResponse || !session) {
      return (
        errorResponse ||
        NextResponse.json({ error: 'Unauthorized', message: 'Authentication required' }, { status: 401 })
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Invalid JSON request body' },
        { status: 400 }
      );
    }

    const parsed = RegisterTokenSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Bad Request',
          message: parsed.error.issues[0]?.message || 'Invalid request payload',
        },
        { status: 400 }
      );
    }

    const { device_installation_id, expo_push_token, platform, app_version } = parsed.data;
    const supabase = getSupabaseAdminClient();

    // Verify existing device installation ownership before upserting (F-13)
    const { data: existing, error: lookupErr } = await supabase
      .from('user_push_devices')
      .select('user_id')
      .eq('device_installation_id', device_installation_id)
      .maybeSingle();

    if (lookupErr) {
      console.error('[register-token-api] Failed to lookup device installation:', lookupErr);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }

    if (existing && existing.user_id !== session.userId) {
      return NextResponse.json(
        { error: 'Forbidden', message: 'Device installation belongs to another user' },
        { status: 403 }
      );
    }

    const nowUtc = new Date().toISOString();
    const { error: upsertErr } = await supabase.from('user_push_devices').upsert(
      {
        device_installation_id,
        user_id: session.userId,
        expo_push_token,
        platform,
        app_version: app_version || '1.0.0',
        notifications_enabled: true,
        last_active_at: nowUtc,
        updated_at: nowUtc,
      },
      { onConflict: 'user_id,device_installation_id' }
    );

    if (upsertErr) {
      console.error('[register-token-api] Failed to upsert device push token:', upsertErr);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      registered: true,
      device_installation_id,
      platform,
    });
  } catch (err) {
    console.error('[register-token-api] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { session, errorResponse } = await requireSession(req);
    if (errorResponse || !session) {
      return (
        errorResponse ||
        NextResponse.json({ error: 'Unauthorized', message: 'Authentication required' }, { status: 401 })
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Invalid JSON request body' },
        { status: 400 }
      );
    }

    const parsed = UnregisterTokenSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Bad Request',
          message: parsed.error.issues[0]?.message || 'device_installation_id is required',
        },
        { status: 400 }
      );
    }

    const { device_installation_id } = parsed.data;
    const supabase = getSupabaseAdminClient();
    const { error: deleteErr } = await supabase
      .from('user_push_devices')
      .delete()
      .eq('device_installation_id', device_installation_id)
      .eq('user_id', session.userId);

    if (deleteErr) {
      console.error('[register-token-api] Failed to delete push device:', deleteErr);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      unregistered: true,
      device_installation_id,
    });
  } catch (err) {
    console.error('[register-token-api] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
