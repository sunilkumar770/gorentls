// src/app/api/admin/compliance/queue/route.ts
// Admin Review Queue API Endpoint
// Master Directive: Admin-authenticated only, returns submitted owner onboarding cases,
// submitted facts snapshot, provider snapshots, and current vs proposed decisions.

import { NextRequest, NextResponse } from 'next/server';
import { resolveAuthenticatedAdmin } from '@/lib/compliance/server-auth';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: NextRequest) {
  try {
    // 1. Secure Admin Check
    const { context: admin, errorResponse } = await resolveAuthenticatedAdmin(req);
    if (errorResponse) {
      return errorResponse;
    }

    const { searchParams } = new URL(req.url);
    const statusFilter = searchParams.get('status')?.toUpperCase();
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '50', 10), 1), 100);

    const adminClient = getSupabaseAdminClient();

    // 2. Query Owner Accounts
    let query = adminClient
      .from('owner_accounts')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(limit);

    if (statusFilter && statusFilter !== 'ALL') {
      query = query.eq('onboarding_status', statusFilter);
    }

    const { data: owners, error: ownersErr } = await query;

    if (ownersErr) {
      console.error('[GET /api/admin/compliance/queue] Query error:', ownersErr);
      return NextResponse.json(
        { success: false, error: 'Failed to fetch owner compliance queue' },
        { status: 500 }
      );
    }

    if (!owners || owners.length === 0) {
      return NextResponse.json({
        success: true,
        total: 0,
        queue: [],
      });
    }

    const ownerIds = owners.map((o) => o.id);

    // 3. Batch Fetch Related Compliance Entities
    const [
      decisionsRes,
      taxProfilesRes,
      gstRes,
      banksRes,
      arrangementsRes,
      kycRes,
      verificationsRes,
    ] = await Promise.all([
      adminClient
        .from('owner_compliance_decisions')
        .select('*')
        .in('owner_id', ownerIds)
        .is('effective_to', null),
      adminClient
        .from('owner_tax_profiles')
        .select('owner_id, pan_last4, pan_holder_name, is_verified, effective_from')
        .in('owner_id', ownerIds)
        .is('effective_to', null),
      adminClient
        .from('owner_gst_registrations')
        .select('owner_id, gstin, state_code, tax_regime, verification_status, is_primary_for_state')
        .in('owner_id', ownerIds),
      adminClient
        .from('owner_bank_accounts')
        .select('owner_id, account_number_last4, ifsc_code, bank_name, verification_status, is_default')
        .in('owner_id', ownerIds),
      adminClient
        .from('owner_collection_arrangements')
        .select('owner_id, requested_model, effective_model, collection_status, payment_provider')
        .in('owner_id', ownerIds),
      adminClient
        .from('owner_kyc_cases')
        .select('owner_id, case_status, risk_score')
        .in('owner_id', ownerIds),
      adminClient
        .from('owner_verification_results')
        .select('owner_id, verification_type, status, provider, verified_at, provider_snapshot')
        .in('owner_id', ownerIds)
        .order('verified_at', { ascending: false }),
    ]);

    // 4. Map & Assemble Queue Items
    const decisionsMap = new Map((decisionsRes.data || []).map((d) => [d.owner_id, d]));
    const taxMap = new Map((taxProfilesRes.data || []).map((t) => [t.owner_id, t]));
    const arrangementsMap = new Map((arrangementsRes.data || []).map((a) => [a.owner_id, a]));
    const kycMap = new Map((kycRes.data || []).map((k) => [k.owner_id, k]));

    const queue = owners.map((owner) => {
      const activeDecision = decisionsMap.get(owner.id);
      const taxProfile = taxMap.get(owner.id);
      const ownerGsts = (gstRes.data || []).filter((g) => g.owner_id === owner.id);
      const primaryGst = ownerGsts.find((g) => g.is_primary_for_state) || ownerGsts[0];
      const ownerBanks = (banksRes.data || []).filter((b) => b.owner_id === owner.id);
      const defaultBank = ownerBanks.find((b) => b.is_default) || ownerBanks[0];
      const arrangement = arrangementsMap.get(owner.id);
      const kycCase = kycMap.get(owner.id);
      const verifications = (verificationsRes.data || []).filter((v) => v.owner_id === owner.id);

      return {
        ownerId: owner.id,
        userId: owner.user_id,
        legalName: owner.legal_name,
        tradeName: owner.trade_name,
        legalEntityType: owner.legal_entity_type,
        onboardingStatus: owner.onboarding_status,
        marketplaceStatus: owner.marketplace_status,
        phone: owner.phone,
        email: owner.email,
        submittedAt: activeDecision?.effective_from || owner.updated_at,
        currentDecision: activeDecision
          ? {
              id: activeDecision.id,
              decision: activeDecision.decision,
              derivedSegment: activeDecision.derived_segment,
              reasons: activeDecision.reasons,
              ruleVersion: activeDecision.rule_version,
              effectiveFrom: activeDecision.effective_from,
            }
          : null,
        proposedDecision: {
          decision: owner.onboarding_status === 'REJECTED' || owner.onboarding_status === 'SUSPENDED'
            ? 'REJECTED'
            : 'APPROVED',
          derivedSegment: activeDecision?.derived_segment || (
            owner.legal_entity_type === 'PRIVATE_LIMITED' || owner.legal_entity_type === 'PUBLIC_LIMITED' || owner.legal_entity_type === 'LLP'
              ? 'CORPORATE_ENTERPRISE'
              : ownerGsts.length > 0
              ? 'GST_REGISTERED_PROPRIETOR'
              : 'MICRO_INDIVIDUAL'
          ),
          ruleVersion: activeDecision?.rule_version || '1.0.0',
        },
        taxProfile: taxProfile
          ? {
              panLast4: taxProfile.pan_last4,
              panHolderName: taxProfile.pan_holder_name,
              isVerified: taxProfile.is_verified,
            }
          : null,
        primaryGstin: primaryGst?.gstin || null,
        gstStatus: primaryGst?.verification_status || 'NOT_PROVIDED',
        gstCount: ownerGsts.length,
        bankAccount: defaultBank
          ? {
              last4: defaultBank.account_number_last4,
              ifsc: defaultBank.ifsc_code,
              bankName: defaultBank.bank_name,
              verificationStatus: defaultBank.verification_status,
            }
          : null,
        collectionArrangement: arrangement
          ? {
              requestedModel: arrangement.requested_model,
              effectiveModel: arrangement.effective_model,
              collectionStatus: arrangement.collection_status,
            }
          : null,
        kycCase: kycCase
          ? {
              status: kycCase.case_status,
              riskScore: kycCase.risk_score,
            }
          : null,
        factsSnapshot: activeDecision?.facts_snapshot || null,
        providerSnapshots: verifications.map((v) => ({
          type: v.verification_type,
          status: v.status,
          provider: v.provider,
          verifiedAt: v.verified_at,
          snapshot: v.provider_snapshot,
        })),
      };
    });

    return NextResponse.json({
      success: true,
      adminId: admin?.userId,
      total: queue.length,
      queue,
    });
  } catch (err: any) {
    console.error('[GET /api/admin/compliance/queue] Unexpected error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
