// src/app/api/admin/compliance/document-url/route.ts
// Secure Document Preview Endpoint via Short-Lived Signed URLs
// Admin-authenticated only. Generates 60-300s TTL signed URLs for private KYC/compliance documents.

import { NextRequest, NextResponse } from 'next/server';
import { resolveAuthenticatedAdmin } from '@/lib/compliance/server-auth';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(req: NextRequest) {
  try {
    // 1. Secure Admin Authentication Guard
    const { context: admin, errorResponse } = await resolveAuthenticatedAdmin(req);
    if (errorResponse) {
      return errorResponse;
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

    const documentId = body?.documentId;
    if (!documentId || !/^[0-9a-fA-F-]{36}$/.test(documentId)) {
      return NextResponse.json(
        { success: false, error: 'Invalid or missing documentId parameter' },
        { status: 400 }
      );
    }

    // TTL configuration: bounded between 60 and 300 seconds (default 120s)
    let ttlSeconds = 120;
    if (typeof body?.expiresInSeconds === 'number') {
      ttlSeconds = Math.max(60, Math.min(300, Math.round(body.expiresInSeconds)));
    }

    const adminClient = getSupabaseAdminClient();

    // 3. Query Document Metadata
    const { data: document, error: docErr } = await adminClient
      .from('owner_documents')
      .select('*')
      .eq('id', documentId)
      .maybeSingle();

    if (docErr || !document) {
      return NextResponse.json(
        { success: false, error: 'Document record not found' },
        { status: 404 }
      );
    }

    // Validate owner exists in owner_accounts
    const { data: owner } = await adminClient
      .from('owner_accounts')
      .select('id')
      .eq('id', document.owner_id)
      .maybeSingle();

    if (!owner) {
      return NextResponse.json(
        { success: false, error: 'Owner associated with document does not exist' },
        { status: 404 }
      );
    }

    // Optional owner validation if client provided ownerId
    if (body?.ownerId && document.owner_id !== body.ownerId) {
      return NextResponse.json(
        { success: false, error: 'Document does not belong to specified owner' },
        { status: 403 }
      );
    }

    const bucketName = document.storage_bucket || 'owner-compliance-documents';

    // 4. Generate Short-Lived Signed URL from Storage Admin Client
    const { data: signedData, error: storageErr } = await adminClient.storage
      .from(bucketName)
      .createSignedUrl(document.storage_path, ttlSeconds);

    if (storageErr) {
      console.error('[POST /api/admin/compliance/document-url] Storage error:', storageErr);
      return NextResponse.json(
        { success: false, error: 'Failed to generate signed document preview URL' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      documentId: document.id,
      ownerId: document.owner_id,
      documentType: document.document_type,
      fileName: document.file_name,
      fileSizeBytes: document.file_size_bytes,
      mimeType: document.mime_type,
      signedUrl: signedData?.signedUrl,
      expiresInSeconds: ttlSeconds,
    });
  } catch (err: any) {
    console.error('[POST /api/admin/compliance/document-url] Unexpected error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
