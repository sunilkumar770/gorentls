// src/app/api/admin/compliance/[ownerId]/route.ts
// Authoritative Admin Owner Compliance Detail Endpoint
// Returns complete, un-redacted compliance facts, provider snapshots, signed document URLs,
// and append-only decision and verification event audit logs.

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

export async function GET(req: NextRequest, { params }: RouteParams) {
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

    const adminClient = getSupabaseAdminClient();

    // 2. Fetch authoritative owner account record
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

    // 3. Concurrently fetch all compliance domain entities
    const [
      addressesRes,
      taxProfilesRes,
      gstRes,
      supplyStatesRes,
      turnoverRes,
      bankRes,
      arrangementsRes,
      kycRes,
      documentsRes,
      consentsRes,
      decisionsRes,
      eventsRes,
      verificationsRes,
    ] = await Promise.all([
      adminClient.from('owner_addresses').select('*').eq('owner_id', resolvedOwnerId),
      adminClient
        .from('owner_tax_profiles')
        .select('id, pan_last4, pan_holder_name, is_verified, effective_from, effective_to, created_at')
        .eq('owner_id', resolvedOwnerId)
        .order('created_at', { ascending: false }),
      adminClient.from('owner_gst_registrations').select('*').eq('owner_id', resolvedOwnerId),
      adminClient.from('owner_supply_states').select('*').eq('owner_id', resolvedOwnerId),
      adminClient
        .from('owner_turnover_declarations')
        .select('*')
        .eq('owner_id', resolvedOwnerId)
        .order('created_at', { ascending: false }),
      adminClient
        .from('owner_bank_accounts')
        .select('id, account_number_last4, ifsc_code, bank_name, branch_name, account_holder_name, account_type, verification_status, is_default, verified_at, created_at')
        .eq('owner_id', resolvedOwnerId),
      adminClient
        .from('owner_collection_arrangements')
        .select('*')
        .eq('owner_id', resolvedOwnerId)
        .maybeSingle(),
      adminClient
        .from('owner_kyc_cases')
        .select('*')
        .eq('owner_id', resolvedOwnerId)
        .maybeSingle(),
      adminClient
        .from('owner_documents')
        .select('*')
        .eq('owner_id', resolvedOwnerId)
        .order('created_at', { ascending: false }),
      adminClient
        .from('owner_consents')
        .select('id, consent_type, document_version, document_hash, agreed_at, created_at')
        .eq('owner_id', resolvedOwnerId)
        .order('agreed_at', { ascending: false }),
      adminClient
        .from('owner_compliance_decisions')
        .select('*')
        .eq('owner_id', resolvedOwnerId)
        .order('created_at', { ascending: false }),
      adminClient
        .from('owner_verification_events')
        .select('*')
        .eq('owner_id', resolvedOwnerId)
        .order('created_at', { ascending: false }),
      adminClient
        .from('owner_verification_results')
        .select('*')
        .eq('owner_id', resolvedOwnerId)
        .order('created_at', { ascending: false }),
    ]);

    // 4. Generate Short-Lived Signed URLs for Documents (300 seconds TTL)
    const rawDocuments = documentsRes.data || [];
    const documentsWithUrls = await Promise.all(
      rawDocuments.map(async (doc) => {
        let signedUrl: string | null = null;
        try {
          const { data: signedData } = await adminClient.storage
            .from(doc.storage_bucket || 'owner-compliance-documents')
            .createSignedUrl(doc.storage_path, 300);
          signedUrl = signedData?.signedUrl || null;
        } catch (storageErr) {
          console.warn(`[admin compliance detail] Storage signed URL generation error for ${doc.id}:`, storageErr);
        }

        return {
          id: doc.id,
          documentType: doc.document_type,
          fileName: doc.file_name,
          fileSizeBytes: doc.file_size_bytes,
          mimeType: doc.mime_type,
          status: doc.status,
          rejectionReason: doc.rejection_reason,
          storagePath: doc.storage_path,
          signedUrl,
          signedUrlExpiresInSeconds: 300,
          createdAt: doc.created_at,
        };
      })
    );

    // 5. Structure & Sanitize Authoritative Detail Payload (Defense-in-depth: strip any ciphertext/hash)
    const sanitizedTaxProfiles = (taxProfilesRes.data || []).map((t) => ({
      id: t.id,
      pan_last4: t.pan_last4,
      panLast4: t.pan_last4,
      pan_holder_name: t.pan_holder_name,
      panHolderName: t.pan_holder_name,
      is_verified: t.is_verified,
      isVerified: t.is_verified,
      effective_from: t.effective_from,
      effective_to: t.effective_to,
      created_at: t.created_at,
    }));

    const sanitizedBankAccounts = (bankRes.data || []).map((b) => ({
      id: b.id,
      account_number_last4: b.account_number_last4,
      accountNumberLast4: b.account_number_last4,
      ifsc_code: b.ifsc_code,
      ifscCode: b.ifsc_code,
      bank_name: b.bank_name,
      bankName: b.bank_name,
      branch_name: b.branch_name,
      account_holder_name: b.account_holder_name,
      account_type: b.account_type,
      verification_status: b.verification_status,
      is_default: b.is_default,
      verified_at: b.verified_at,
      created_at: b.created_at,
    }));

    const currentTax = sanitizedTaxProfiles.find((t) => !t.effective_to) || null;

    const rawGstRegistrations = gstRes.data || [];
    const gstRegistrationsWithSnapshots = rawGstRegistrations.map((g) => {
      const matchingVerif = (verificationsRes.data || []).find(
        (v) =>
          v.verification_type === 'GSTIN' &&
          (v.provider_snapshot?.gstin === g.gstin ||
            v.provider_snapshot?.id_number === g.gstin ||
            v.reference_id === g.gstin)
      );
      return {
        ...g,
        provider_snapshot: matchingVerif?.provider_snapshot || null,
        providerSnapshot: matchingVerif?.provider_snapshot || null,
      };
    });

    const addresses = addressesRes.data || [];
    const registeredAddress =
      addresses.find((a: any) => a.address_type === 'REGISTERED') ||
      addresses[0] ||
      null;

    const payload = {
      success: true,
      owner: {
        id: owner.id,
        userId: owner.user_id,
        legalName: owner.legal_name,
        tradeName: owner.trade_name,
        legalEntityType: owner.legal_entity_type,
        onboardingStatus: owner.onboarding_status,
        marketplaceStatus: owner.marketplace_status,
        phone: owner.phone,
        email: owner.email,
        metadata: owner.metadata || {},
        createdAt: owner.created_at,
        updatedAt: owner.updated_at,
      },
      addresses,
      registeredAddress,
      taxProfiles: sanitizedTaxProfiles,
      currentTaxProfile: currentTax,
      gstRegistrations: gstRegistrationsWithSnapshots,
      supplyStates: supplyStatesRes.data || [],
      turnoverDeclarations: turnoverRes.data || [],
      bankAccounts: sanitizedBankAccounts,
      collectionArrangement: arrangementsRes.data || null,
      kycCase: kycRes.data || null,
      documents: documentsWithUrls,
      consents: consentsRes.data || [],
      decisionsHistory: decisionsRes.data || [],
      activeDecision: (decisionsRes.data || []).find((d) => !d.effective_to) || null,
      verificationEvents: eventsRes.data || [],
      verificationResults: verificationsRes.data || [],
    };

    return NextResponse.json(payload);
  } catch (err: any) {
    console.error('[GET /api/admin/compliance/[ownerId]] Unexpected error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
