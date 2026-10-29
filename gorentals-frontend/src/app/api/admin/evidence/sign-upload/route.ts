import { NextRequest, NextResponse } from 'next/server';
import path from 'path';
import crypto from 'crypto';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';

export const dynamic = 'force-dynamic';

const STORAGE_BUCKET = 'rentals-evidence';

export async function POST(req: NextRequest) {
  try {
    // 1. Authenticate admin
    const authHeader = req.headers.get('Authorization');
    const token = authHeader?.startsWith('Bearer ')
      ? authHeader.substring(7)
      : req.cookies.get('gorentals_token')?.value || req.cookies.get('token')?.value;

    if (!token) {
      return NextResponse.json({ error: 'Unauthorized: missing token' }, { status: 401 });
    }

    const payload = await verifyAndParseToken(token);
    if (!payload || isTokenExpired(payload)) {
      return NextResponse.json({ error: 'Unauthorized: invalid token' }, { status: 401 });
    }

    const role = (payload as any).role || (payload as any).app_metadata?.role;
    if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
      return NextResponse.json({ error: 'Forbidden: Admin access required' }, { status: 403 });
    }

    // 2. Validate request payload
    const body = await req.json();
    const { bookingId, fileName, mimeType } = body || {};

    if (!bookingId || !fileName) {
      return NextResponse.json(
        { error: 'Missing required parameters: bookingId and fileName are required' },
        { status: 400 }
      );
    }

    const rawExt = path.extname(fileName).replace(/^\./, '').toLowerCase();
    const cleanExt = ['jpg', 'jpeg', 'png', 'webp', 'pdf'].includes(rawExt) ? rawExt : 'jpg';
    const evidenceId = crypto.randomUUID();
    const storagePath = `${bookingId}/${evidenceId}.${cleanExt}`;

    const adminClient = getSupabaseAdminClient();

    // 3. Generate signed upload URL, failing closed on any error
    const { data: uploadData, error: storageError } = await adminClient.storage
      .from(STORAGE_BUCKET)
      .createSignedUploadUrl(storagePath);

    if (storageError) {
      console.error('[admin/evidence/sign-upload] createSignedUploadUrl failed:', storageError);
      return NextResponse.json(
        { error: 'Storage signing failed: ' + (storageError.message || 'Unable to generate signed URL') },
        { status: 500 }
      );
    }

    if (!uploadData?.signedUrl) {
      console.error('[admin/evidence/sign-upload] Storage client returned empty signed URL');
      return NextResponse.json(
        { error: 'Storage client failed to generate signed URL' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      signedUrl: uploadData.signedUrl,
      token: uploadData.token,
      path: storagePath,
      evidenceId,
    });
  } catch (err: any) {
    console.error('[admin/evidence/sign-upload] Unexpected failure:', err);
    return NextResponse.json(
      { error: err.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
