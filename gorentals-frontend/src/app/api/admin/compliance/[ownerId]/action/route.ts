// src/app/api/admin/compliance/[ownerId]/action/route.ts
// Admin Compliance Action Endpoint
// Master Directives:
// 1. Admin-authenticated only.
// 2. Mandatory non-empty reason required for EVERY action.
// 3. Append-only semantics: creates new decision and audit event rows without overwriting.
// 4. Updates owner account onboarding and marketplace status accordingly.

import { NextRequest, NextResponse } from 'next/server';
import { resolveAuthenticatedAdmin } from '@/lib/compliance/server-auth';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface RouteParams {
  params: Promise<{
    ownerId: string;
  }>;
}

const ALLOWED_ACTIONS = ['approve', 'reject', 'request_info', 'suspend'] as const;
type AdminAction = (typeof ALLOWED_ACTIONS)[number];

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    // 1. Secure Admin Authentication Guard
    const { context: admin, errorResponse } = await resolveAuthenticatedAdmin(req);
    if (errorResponse) {
      return errorResponse;
    }

    const { ownerId } = await params;
    if (!ownerId || !/^[0-9a-fA-F-]{36}$/.test(ownerId)) {
      return NextResponse.json(
        { success: false, error: 'Invalid or missing ownerId parameter' },
        { status: 400 }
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

    const action = String(body?.action || '').toLowerCase().trim() as AdminAction;
    if (!ALLOWED_ACTIONS.includes(action)) {
      return NextResponse.json(
        {
          success: false,
          error: `Invalid action '${body?.action}'. Allowed actions: ${ALLOWED_ACTIONS.join(', ')}`,
        },
        { status: 400 }
      );
    }

    // Mandatory non-empty reason validation
    const rawReason = body?.reason;
    if (!rawReason || typeof rawReason !== 'string' || rawReason.trim().length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'Mandatory non-empty reason is required for all administrative compliance actions',
        },
        { status: 400 }
      );
    }

    const reason = rawReason.trim();
    const notes = typeof body?.notes === 'string' ? body.notes.trim() : null;

    const adminClient = getSupabaseAdminClient();

    // 3. Fetch Authoritative Owner Account
    const { data: owner, error: ownerErr } = await adminClient
      .from('owner_accounts')
      .select('*')
      .or(`id.eq.${ownerId},user_id.eq.${ownerId}`)
      .maybeSingle();

    if (ownerErr || !owner) {
      return NextResponse.json(
        { success: false, error: 'Owner account not found' },
        { status: 404 }
      );
    }

    const resolvedOwnerId = owner.id;
    const nowIso = new Date().toISOString();

    // 4. Map Action to Target Statuses & Decisions
    let targetDecision: 'APPROVED' | 'REJECTED' | 'MANUAL_REVIEW_REQUIRED' | 'SUSPENDED';
    let targetOnboardingStatus: 'APPROVED' | 'REJECTED' | 'UNDER_REVIEW' | 'SUSPENDED';
    let targetMarketplaceStatus: 'ACTIVE' | 'SUSPENDED' | 'REVIEW_REQUIRED';
    let eventType: string;

    switch (action) {
      case 'approve':
        targetDecision = 'APPROVED';
        targetOnboardingStatus = 'APPROVED';
        targetMarketplaceStatus = 'ACTIVE';
        eventType = 'ADMIN_COMPLIANCE_APPROVED';
        break;
      case 'reject':
        targetDecision = 'REJECTED';
        targetOnboardingStatus = 'REJECTED';
        targetMarketplaceStatus = 'SUSPENDED';
        eventType = 'ADMIN_COMPLIANCE_REJECTED';
        break;
      case 'request_info':
        targetDecision = 'MANUAL_REVIEW_REQUIRED';
        targetOnboardingStatus = 'UNDER_REVIEW';
        targetMarketplaceStatus = 'REVIEW_REQUIRED';
        eventType = 'ADMIN_COMPLIANCE_REQUEST_INFO';
        break;
      case 'suspend':
        targetDecision = 'SUSPENDED';
        targetOnboardingStatus = 'SUSPENDED';
        targetMarketplaceStatus = 'SUSPENDED';
        eventType = 'ADMIN_COMPLIANCE_SUSPENDED';
        break;
    }

    // 5. Fetch previous active decision to retain derived_segment and rule_version
    const { data: prevDecision } = await adminClient
      .from('owner_compliance_decisions')
      .select('*')
      .eq('owner_id', resolvedOwnerId)
      .is('effective_to', null)
      .maybeSingle();

    const derivedSegment = prevDecision?.derived_segment || 'MICRO_INDIVIDUAL';
    const ruleVersion = prevDecision?.rule_version || '1.0.0';
    const legacyCategory = prevDecision?.legacy_category || null;

    // 6. Execute Append-Only State Transitions

    let retireTimestamp = nowIso;
    if (prevDecision?.effective_from) {
      const fromTime = new Date(prevDecision.effective_from).getTime();
      const nowTime = new Date(nowIso).getTime();
      if (fromTime >= nowTime) {
        retireTimestamp = new Date(fromTime + 1000).toISOString();
      }
    }

    // 6a. Retire previous active decision if one exists
    if (prevDecision) {
      const { error: retireErr } = await adminClient
        .from('owner_compliance_decisions')
        .update({ effective_to: retireTimestamp })
        .eq('id', prevDecision.id);

      if (retireErr) {
        console.error('[POST /api/admin/compliance/action] Failed to retire previous decision:', retireErr);
        return NextResponse.json(
          { success: false, error: 'Database error retiring existing compliance decision' },
          { status: 500 }
        );
      }
    }

    // 6b. Insert NEW decision row (append-only)
    const newDecisionPayload = {
      owner_id: resolvedOwnerId,
      derived_segment: derivedSegment,
      legacy_category: legacyCategory,
      decision: targetDecision,
      facts_snapshot: {
        action,
        reason,
        notes,
        previousDecision: prevDecision?.decision || null,
        adminUserId: admin?.userId,
        timestamp: nowIso,
      },
      reasons: [reason],
      rule_version: ruleVersion,
      effective_from: retireTimestamp,
      effective_to: null,
      decided_by: admin?.userId || null,
    };

    const { data: insertedDecision, error: decisionInsertErr } = await adminClient
      .from('owner_compliance_decisions')
      .insert(newDecisionPayload)
      .select('*')
      .single();

    if (decisionInsertErr) {
      console.error('[POST /api/admin/compliance/action] Decision insert error:', decisionInsertErr);
      return NextResponse.json(
        { success: false, error: 'Failed to record administrative compliance decision' },
        { status: 500 }
      );
    }

    // 6c. Append Audit Event to owner_verification_events (strictly append-only)
    const { error: eventErr } = await adminClient.from('owner_verification_events').insert({
      owner_id: resolvedOwnerId,
      event_type: eventType,
      actor_type: 'ADMIN',
      actor_id: admin?.userId || null,
      payload: {
        action,
        reason,
        notes,
        previousDecision: prevDecision?.decision || null,
        newDecision: targetDecision,
        previousOnboardingStatus: owner.onboarding_status,
        newOnboardingStatus: targetOnboardingStatus,
        previousMarketplaceStatus: owner.marketplace_status,
        newMarketplaceStatus: targetMarketplaceStatus,
        decisionId: insertedDecision.id,
      },
    });

    if (eventErr) {
      console.warn('[POST /api/admin/compliance/action] Audit event log warning:', eventErr);
    }

    // 6d. Update owner_accounts status
    const { error: ownerUpdateErr } = await adminClient
      .from('owner_accounts')
      .update({
        onboarding_status: targetOnboardingStatus,
        marketplace_status: targetMarketplaceStatus,
        updated_at: nowIso,
      })
      .eq('id', resolvedOwnerId);

    if (ownerUpdateErr) {
      console.error('[POST /api/admin/compliance/action] Owner account update error:', ownerUpdateErr);
      return NextResponse.json(
        { success: false, error: 'Failed to update owner account status' },
        { status: 500 }
      );
    }

    // 6e. Update KYC case & documents if present
    try {
      const kycStatusMap: Record<string, string> = {
        approve: 'APPROVED',
        reject: 'REJECTED',
        request_info: 'MANUAL_REVIEW',
        suspend: 'REJECTED',
      };

      await adminClient
        .from('owner_kyc_cases')
        .update({
          case_status: kycStatusMap[action] || 'MANUAL_REVIEW',
          reviewer_id: admin?.userId || null,
          reviewed_at: nowIso,
          review_notes: reason,
          updated_at: nowIso,
        })
        .eq('owner_id', resolvedOwnerId);

      if (action === 'approve') {
        await adminClient
          .from('owner_documents')
          .update({ status: 'VERIFIED', updated_at: nowIso })
          .eq('owner_id', resolvedOwnerId)
          .in('status', ['PENDING_UPLOAD', 'UPLOADED', 'VERIFYING']);
      } else if (action === 'reject') {
        await adminClient
          .from('owner_documents')
          .update({ status: 'REJECTED', rejection_reason: reason, updated_at: nowIso })
          .eq('owner_id', resolvedOwnerId)
          .neq('status', 'VERIFIED');
      }
    } catch (kycDocErr) {
      console.warn('[POST /api/admin/compliance/action] KYC/document sync warning:', kycDocErr);
    }

    return NextResponse.json({
      success: true,
      action,
      decision: targetDecision,
      onboardingStatus: targetOnboardingStatus,
      marketplaceStatus: targetMarketplaceStatus,
      decisionId: insertedDecision.id,
      decidedAt: nowIso,
    });
  } catch (err: any) {
    console.error('[POST /api/admin/compliance/[ownerId]/action] Unexpected error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
