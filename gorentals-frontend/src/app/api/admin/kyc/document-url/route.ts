// src/app/api/admin/kyc/document-url/route.ts
// Admin-Only Signed URL Generator for KYC Documents with 15-Minute Max TTL & Audit Logging
// File: src/app/api/admin/kyc/document-url/route.ts

import { NextRequest, NextResponse } from 'next/server';
import { resolveAuthenticatedAdmin } from '@/lib/compliance/server-auth';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { POST as complianceDocumentUrlPost } from '@/app/api/admin/compliance/document-url/route';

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
    const rawBodyText = await req.text();
    let body: any;
    try {
      body = rawBodyText ? JSON.parse(rawBodyText) : {};
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON body' },
        { status: 400 }
      );
    }

    // Delegate documentId-based compliance document requests to the shared compliance endpoint
    if (body?.documentId && !body?.object_path && !body?.objectPath) {
      const delegatedReq = new NextRequest(req.url, {
        method: 'POST',
        headers: req.headers,
        body: rawBodyText,
      });
      return complianceDocumentUrlPost(delegatedReq);
    }

    const objectPath = (body?.object_path || body?.objectPath || '').trim();
    if (!objectPath) {
      return NextResponse.json(
        { success: false, error: 'Missing object_path parameter' },
        { status: 400 }
      );
    }

    let decodedObjectPath: string;
    try {
      decodedObjectPath = decodeURIComponent(objectPath);
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid object_path: malformed URL encoding' },
        { status: 400 }
      );
    }

    // Path traversal prevention (raw + URL-decoded): reject '..' or leading '/' or null bytes
    if (
      objectPath.includes('..') || objectPath.startsWith('/') || objectPath.startsWith('\\') ||
      decodedObjectPath.includes('..') || decodedObjectPath.includes('\0') || decodedObjectPath.startsWith('/') || decodedObjectPath.startsWith('\\')
    ) {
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

    const preferredBucket =
      body?.bucket === 'kyc-documents-private' ? 'kyc-documents-private' : 'kyc-documents';
    const fallbackBucket =
      preferredBucket === 'kyc-documents' ? 'kyc-documents-private' : 'kyc-documents';

    // 4. Generate Short-Lived Signed URL from canonical KYC storage bucket (with legacy fallback)
    let { data: signedData, error: storageErr } = await adminClient.storage
      .from(preferredBucket)
      .createSignedUrl(objectPath, effectiveTtl);

    if (storageErr || !signedData?.signedUrl) {
      const retry = await adminClient.storage
        .from(fallbackBucket)
        .createSignedUrl(objectPath, effectiveTtl);
      if (!retry.error && retry.data?.signedUrl) {
        signedData = retry.data;
        storageErr = null;
      }
    }

    if (storageErr || !signedData?.signedUrl) {
      console.error('[kyc/document-url] Storage signed URL generation error:', storageErr);
      return NextResponse.json(
        { success: false, error: 'Failed to generate signed document URL' },
        { status: 404 }
      );
    }

    // 5. Insert Immutable Audit Log Row into public.kyc_document_access_logs (fail-closed)
    const ip = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || 'unknown';

    const { error: auditErr } = await adminClient.from('kyc_document_access_logs').insert({
      admin_user_id: admin.userId,
      store_id: storeId,
      object_path: objectPath,
      signed_url_ttl_seconds: effectiveTtl,
      ip_address: ip,
      user_agent: userAgent,
    });

    if (auditErr) {
      console.error('[kyc/document-url] Fail-closed audit log insert error:', auditErr);
      return NextResponse.json(
        { success: false, error: 'Failed to record document access audit log' },
        { status: 500 }
      );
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
      { success: false, error: 'Internal Server Error' },
      { status: 500 }
    );
  }
}
