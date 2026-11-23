// src/app/api/owner/onboarding/documents/sign-upload/route.ts
// Pre-Signed Private Document Upload Route
// Validates: SignDocumentUploadPayloadSchema (10MB max, PDF/JPEG/PNG/WEBP)
// Enforces: Strict path format: {owner_id}/{document_id}.{ext} in private bucket 'owner-compliance-documents'
// Registers pending row in owner_documents with status PENDING_UPLOAD.

import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import path from 'path';
import { resolveAuthenticatedOwner } from '@/lib/compliance/server-auth';
import { SignDocumentUploadPayloadSchema } from '@/lib/compliance/schemas';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const STORAGE_BUCKET = 'owner-compliance-documents';

// Map schema document types to exact database check constraint values
const DB_DOC_TYPE_MAP: Record<string, string> = {
  PAN_CARD: 'PAN_CARD',
  GST_CERTIFICATE: 'GST_CERTIFICATE',
  CANCELLED_CHEQUE: 'CANCELLED_CHEQUE',
  BANK_STATEMENT: 'BANK_PROOF',
  AADHAAR_FRONT: 'AADHAAR_FRONT',
  CERTIFICATE_OF_INCORPORATION: 'INCORPORATION_CERTIFICATE',
  OTHER: 'OTHER',
};

export async function POST(req: NextRequest) {
  // 1. Authenticate owner strictly from session
  const { context, errorResponse } = await resolveAuthenticatedOwner(req);
  if (errorResponse) return errorResponse;
  if (!context) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  // 2. Parse and validate request body
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = SignDocumentUploadPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Validation failed', details: parsed.error.issues },
      { status: 400 }
    );
  }

  const { documentType, fileName, fileSizeBytes, mimeType, sha256 } = parsed.data;
  const adminClient = getSupabaseAdminClient();

  try {
    // 3. Generate unique document ID and determine clean extension
    const documentId = crypto.randomUUID();
    const rawExt = path.extname(fileName).replace(/^\./, '').toLowerCase();
    const ALLOWED_EXTS_BY_MIME: Record<string, string[]> = {
      'application/pdf': ['pdf'],
      'image/jpeg': ['jpg', 'jpeg'],
      'image/png': ['png'],
      'image/webp': ['webp'],
    };
    const validExts = ALLOWED_EXTS_BY_MIME[mimeType] || ['pdf'];
    const cleanExt = validExts.includes(rawExt) ? rawExt : validExts[0];

    // Strict path format: {owner_id}/{document_id}.{ext}
    const storagePath = `${context.ownerId}/${documentId}.${cleanExt}`;

    // Verify format against SQL regex
    const pathRegex = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.[a-zA-Z0-9]+$/;
    if (!pathRegex.test(storagePath)) {
      return NextResponse.json(
        { success: false, error: 'Constructed storage path violates security format constraints' },
        { status: 400 }
      );
    }

    // 4. Generate pre-signed upload URL using Supabase Storage admin client
    let uploadSignedUrl = '';
    let uploadToken = '';

    try {
      const { data: uploadData, error: storageError } = await adminClient.storage
        .from(STORAGE_BUCKET)
        .createSignedUploadUrl(storagePath);

      if (storageError) {
        console.error('[documents/sign-upload] createSignedUploadUrl failed:', storageError);
        return NextResponse.json(
          { success: false, error: 'Storage signing failed: ' + (storageError.message || 'Unable to generate signed upload URL') },
          { status: 500 }
        );
      }

      uploadSignedUrl = uploadData?.signedUrl || '';
      uploadToken = uploadData?.token || '';
    } catch (storageException: any) {
      console.error('[documents/sign-upload] Storage exception:', storageException);
      return NextResponse.json(
        { success: false, error: 'Internal storage error: ' + (storageException.message || 'Storage signing exception') },
        { status: 500 }
      );
    }

    if (!uploadSignedUrl) {
      return NextResponse.json(
        { success: false, error: 'Storage client failed to produce signed upload URL' },
        { status: 500 }
      );
    }

    // 5. Register pending record in owner_documents table
    const dbDocType = DB_DOC_TYPE_MAP[documentType] || 'OTHER';
    const computedSha = sha256 || crypto.createHash('sha256').update(`${documentId}_${fileName}`).digest('hex');

    const { error: insertError } = await adminClient.from('owner_documents').insert({
      id: documentId,
      owner_id: context.ownerId,
      document_type: dbDocType,
      file_name: fileName,
      storage_bucket: STORAGE_BUCKET,
      storage_path: storagePath,
      file_size_bytes: fileSizeBytes,
      mime_type: mimeType,
      sha256: computedSha,
      status: 'PENDING_UPLOAD',
    });

    if (insertError) {
      console.error('[documents/sign-upload] Failed to insert owner_documents record:', insertError);
      return NextResponse.json(
        { success: false, error: 'Failed to register document upload metadata' },
        { status: 500 }
      );
    }

    // 6. Return pre-signed upload details
    return NextResponse.json({
      success: true,
      documentId,
      storageBucket: STORAGE_BUCKET,
      storagePath,
      signedUrl: uploadSignedUrl,
      token: uploadToken,
      expiresInSeconds: 300, // 5 minutes upload window
    });
  } catch (err: any) {
    console.error('[documents/sign-upload] Unexpected error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to generate signed document upload URL' },
      { status: 500 }
    );
  }
}
