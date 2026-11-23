// src/app/api/admin/kyc/document-url/route.ts
// Admin-Only Signed URL Generator for KYC Documents with 15-Minute Max TTL & Audit Logging
// File: src/app/api/admin/kyc/document-url/route.ts

import { NextRequest, NextResponse } from 'next/server';
import { resolveAuthenticatedAdmin } from '@/lib/compliance/server-auth';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(req: NextRequest) {
  try {
    // 1. Enforce Admin Authentication Guard
    const { context: admin, errorResponse } = await resolveAuthenticatedAdmin(req);
    if (errorResponse) {
      return errorResponse;
    }
    if (!admin) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Admin authentication required' },
        { status: 401 }
      );
    }

    const role = (admin.role || '').toUpperCase();
    if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
      return NextResponse.json(
        { success: false, error: 'Forbidden: administrative privilege required' },
        { status: 403 }
      );
    }

    // 2. Parse & Validate Request Body
    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON body' },
        { status: 400 }
      );
    }

    const objectPath = (body?.object_path || body?.objectPath || '').trim();
    if (!objectPath) {
      return NextResponse.json(
        { success: false, error: 'Missing object_path parameter' },
        { status: 400 }
      );
    }

    // Path traversal prevention: reject '..' or leading '/'
    if (objectPath.includes('..') || objectPath.startsWith('/') || objectPath.startsWith('\\')) {
      return NextResponse.json(
        { success: false, error: 'Invalid object_path: path traversal detected' },
        { status: 400 }
      );
    }

    // 3. Clamp TTL: between 60 and 900 seconds (15 minutes max, default 900s)
    const rawTtl = typeof body?.ttl_seconds === 'number' ? body.ttl_seconds : (body?.ttlSeconds ?? 900);
    const effectiveTtl = Math.min(900, Math.max(60, Math.round(rawTtl)));

    const storeId = body?.store_id || body?.storeId || null;
    const adminClient = getSupabaseAdminClient();

    // 4. Generate Short-Lived Signed URL from private storage bucket
    const { data: signedData, error: storageErr } = await adminClient.storage
      .from('kyc-documents-private')
      .createSignedUrl(objectPath, effectiveTtl);

    if (storageErr || !signedData?.signedUrl) {
      console.error('[kyc/document-url] Storage signed URL generation error:', storageErr);
      return NextResponse.json(
        { success: false, error: 'Failed to generate signed document URL', details: storageErr?.message },
        { status: 404 }
      );
    }

    // 5. Insert Immutable Audit Log Row into public.kyc_document_access_logs
    const ip = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || 'unknown';

    try {
      await adminClient.from('kyc_document_access_logs').insert({
        admin_user_id: admin.userId,
        store_id: storeId,
        object_path: objectPath,
        signed_url_ttl_seconds: effectiveTtl,
        ip_address: ip,
        user_agent: userAgent,
      });
    } catch (auditErr) {
      console.warn('[kyc/document-url] Warning recording document access audit log:', auditErr);
    }

    return NextResponse.json({
      success: true,
      signedUrl: signedData.signedUrl,
      signed_url: signedData.signedUrl,
      expiresInSeconds: effectiveTtl,
      expires_in_seconds: effectiveTtl,
    });
  } catch (err: any) {
    console.error('[kyc/document-url] Unexpected error:', err);
    return NextResponse.json(
      { success: false, error: 'Internal Server Error', message: err.message },
      { status: 500 }
    );
  }
}
