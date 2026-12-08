import { NextResponse } from 'next/server';
import path from 'path';
import crypto from 'crypto';
import { z } from 'zod';
import { createApiHandler } from '@/lib/api/createApiHandler';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

const STORAGE_BUCKET = 'rentals-evidence';
const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'pdf']);

const SignEvidenceUploadSchema = z.object({
  bookingId: z.string().uuid('Invalid bookingId: must be a valid UUID'),
  fileName: z
    .string()
    .trim()
    .min(1, 'fileName is required')
    .refine(
      (name) => !name.includes('..') && !name.includes('/') && !name.includes('\\'),
      'Invalid fileName: path traversal or directory separators are not allowed'
    )
    .refine((name) => {
      const ext = path.extname(name).replace(/^\./, '').toLowerCase();
      return ALLOWED_EXTENSIONS.has(ext);
    }, 'Unsupported file extension. Allowed: jpg, jpeg, png, webp, pdf'),
  mimeType: z.string().optional(),
});

export const POST = createApiHandler({
  auth: { allowedRoles: ['ADMIN', 'SUPER_ADMIN'] },
  bodySchema: SignEvidenceUploadSchema,
  handler: async ({ body }) => {
    const adminClient = getSupabaseAdminClient();

    // Verify booking exists before signing upload URL
    const { data: booking, error: bookingError } = await adminClient
      .from('bookings')
      .select('id')
      .eq('id', body.bookingId)
      .maybeSingle();

    if (bookingError) {
      console.error('[admin/evidence/sign-upload] Booking lookup failed:', bookingError);
      return NextResponse.json(
        { success: false, error: 'Internal Server Error' },
        { status: 500 }
      );
    }

    if (!booking) {
      return NextResponse.json(
        { success: false, error: 'Booking not found' },
        { status: 404 }
      );
    }

    const cleanExt = path.extname(body.fileName).replace(/^\./, '').toLowerCase();
    const evidenceId = crypto.randomUUID();
    const storagePath = `${body.bookingId}/${evidenceId}.${cleanExt}`;

    // Generate signed upload URL, failing closed on any error
    const { data: uploadData, error: storageError } = await adminClient.storage
      .from(STORAGE_BUCKET)
      .createSignedUploadUrl(storagePath);

    if (storageError || !uploadData?.signedUrl) {
      console.error('[admin/evidence/sign-upload] createSignedUploadUrl failed:', storageError);
      return NextResponse.json(
        { success: false, error: 'Storage signing failed' },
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
  },
});
