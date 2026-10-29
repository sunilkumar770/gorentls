// src/app/api/owner/onboarding/verify-gstin/route.ts
// Server-Verified GSTIN Route
// Validates: VerifyGstinPayloadSchema (regex, checksum, state match)
// Enforces: Sandbox/manual mode -> marks verification status MANUAL_REVIEW, NEVER claims 'verified' when manual.
// Appends snapshot to owner_verification_results.

import { NextRequest, NextResponse } from 'next/server';
import { resolveAuthenticatedOwner, enforceOnboardingRateLimit } from '@/lib/compliance/server-auth';
import { VerifyGstinPayloadSchema } from '@/lib/compliance/schemas';
import { getGstVerificationProvider } from '@/lib/compliance/providers/gst';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(req: NextRequest) {
  // 1. Authenticate owner strictly from session
  const { context, errorResponse } = await resolveAuthenticatedOwner(req);
  if (errorResponse) return errorResponse;
  if (!context) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  // Enforce route-specific rate limit on GSTIN verification
  const gstinRateLimit = await enforceOnboardingRateLimit(req, context.userId);
  if (gstinRateLimit) return gstinRateLimit;

  // 2. Parse and validate payload
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = VerifyGstinPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Validation failed', details: parsed.error.issues },
      { status: 400 }
    );
  }

  const { gstin, stateCode, tradeName } = parsed.data;
  const adminClient = getSupabaseAdminClient();

  try {
    // 3. Execute provider verification
    const provider = getGstVerificationProvider();
    let providerResult;

    try {
      providerResult = await provider.verifyGstin(gstin, stateCode, tradeName);
    } catch (providerErr: any) {
      // Provider failure -> safely default to MANUAL_REVIEW without crashing
      console.warn('[verify-gstin] Provider call failed, defaulting to MANUAL_REVIEW:', providerErr);
      providerResult = {
        provider: 'PROVIDER_ERROR_FALLBACK',
        referenceId: `fallback_${Date.now()}`,
        status: 'ERROR' as const,
        verificationStatus: 'MANUAL_REVIEW' as const,
        errorMessage: providerErr?.message || 'External provider unavailable',
        rawResponse: { error: String(providerErr) },
      };
    }

    // 4. Record snapshot in owner_verification_results (Append-Only)
    try {
      await adminClient.from('owner_verification_results').insert({
        owner_id: context.ownerId,
        verification_type: 'GSTIN',
        provider: providerResult.provider,
        reference_id: providerResult.referenceId,
        status: providerResult.status,
        provider_snapshot: {
          ...(providerResult.rawResponse || {}),
          gstin,
          stateCode,
          verificationStatus: providerResult.verificationStatus,
          requiresManualReview: providerResult.verificationStatus === 'MANUAL_REVIEW',
        },
        verified_at: new Date().toISOString(),
      });
    } catch (dbErr) {
      console.error('[verify-gstin] Failed to append owner_verification_results:', dbErr);
      // Non-fatal if DB audit insert encounters transient issue, but log prominently
    }

    // 5. Return sanitized result to client
    return NextResponse.json({
      success: true,
      verificationStatus: providerResult.verificationStatus,
      gstin,
      stateCode,
      tradeName: providerResult.tradeName || tradeName || null,
      legalBusinessName: providerResult.legalBusinessName || null,
      referenceId: providerResult.referenceId,
      requiresManualReview: providerResult.verificationStatus === 'MANUAL_REVIEW',
    });
  } catch (err: any) {
    console.error('[verify-gstin] Unexpected error:', err);
    // Hardening: Return REVIEW_REQUIRED / MANUAL_REVIEW instead of crashing
    return NextResponse.json({
      success: true,
      verificationStatus: 'MANUAL_REVIEW',
      gstin,
      stateCode,
      requiresManualReview: true,
      message: 'Verification queued for manual compliance review',
    });
  }
}
