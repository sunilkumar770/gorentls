// src/app/api/owner/onboarding/status/route.ts
// Authoritative Onboarding & Compliance Status Route
// Queries: owner_current_compliance view, owner_onboarding_drafts, and owner_documents.
// Returns: Safe compliance summary, document upload statuses, friendly segment label, and draft revision.

import { NextRequest, NextResponse } from 'next/server';
import { resolveAuthenticatedOwner } from '@/lib/compliance/server-auth';
import { getFriendlySegmentLabel } from '@/lib/compliance/classifier';
import { type DerivedSegment } from '@/lib/compliance/types';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: NextRequest) {
  // 1. Authenticate owner strictly from session
  const { context, errorResponse } = await resolveAuthenticatedOwner(req);
  if (errorResponse) return errorResponse;
  if (!context) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const adminClient = getSupabaseAdminClient();

  try {
    // 2. Query security-invoker view owner_current_compliance
    const { data: complianceView, error: viewError } = await adminClient
      .from('owner_current_compliance')
      .select('*')
      .eq('owner_id', context.ownerId)
      .maybeSingle();

    if (viewError) {
      console.warn('[status] Compliance view lookup warning:', viewError);
    }

    // 3. Query draft revision
    const { data: draftRecord } = await adminClient
      .from('owner_onboarding_drafts')
      .select('revision, current_step')
      .eq('owner_id', context.ownerId)
      .maybeSingle();

    // 4. Query uploaded documents
    const { data: documentsData } = await adminClient
      .from('owner_documents')
      .select('id, document_type, file_name, status, created_at')
      .eq('owner_id', context.ownerId)
      .order('created_at', { ascending: false });

    // 5. Derive friendly segment label
    const rawSegment = (complianceView?.derived_segment || 'REVIEW_REQUIRED') as DerivedSegment;
    const friendlyLabel = getFriendlySegmentLabel(rawSegment);

    // 6. Return safe compliance summary
    return NextResponse.json({
      success: true,
      onboardingStatus: context.ownerAccount.onboarding_status,
      marketplaceStatus: context.ownerAccount.marketplace_status,
      draftRevision: draftRecord ? Number(draftRecord.revision) : 1,
      currentStep: draftRecord?.current_step || 'INITIAL',
      compliance: {
        derivedSegment: friendlyLabel,
        complianceDecision: complianceView?.compliance_decision || 'MANUAL_REVIEW_REQUIRED',
        reasons: complianceView?.compliance_reasons || [],
        panVerified: Boolean(complianceView?.pan_verified),
        panLast4: complianceView?.pan_last4 || null,
        panHolderName: complianceView?.pan_holder_name || null,
        primaryGstin: complianceView?.primary_gstin || null,
        gstTaxRegime: complianceView?.gst_tax_regime || null,
        gstVerificationStatus: complianceView?.gst_verification_status || 'NOT_PROVIDED',
        bankAccountLast4: complianceView?.bank_account_last4 || null,
        bankVerificationStatus: complianceView?.bank_verification_status || 'NOT_PROVIDED',
        collectionModel: complianceView?.collection_model || 'OWNER_COLLECTS',
        collectionStatus: complianceView?.collection_status || 'PENDING_SETUP',
      },
      documents: (documentsData || []).map((doc) => ({
        id: doc.id,
        documentType: doc.document_type,
        fileName: doc.file_name,
        status: doc.status,
        createdAt: doc.created_at,
      })),
    });
  } catch (err: any) {
    console.error('[status] Unexpected error querying compliance status:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to retrieve owner onboarding status' },
      { status: 500 }
    );
  }
}
