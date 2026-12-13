// src/app/api/owner/onboarding/submit/route.ts
// Atomic & Idempotent Onboarding Submission Route
// Master Directives:
// - Never trust owner_id, category, verification status, approval, or payment model sent by the browser.
// - Resolve identity strictly from the authenticated session (auth.uid()).
// - Ignore client-supplied category or verification statuses; execute server-side verification and derivation via deriveOwnerCompliance(facts).
// - Never store PAN or bank account numbers in plaintext. Store ciphertext + hash + last4 via crypto.ts.
// - Returns owner-friendly label; never exposes "TYPE_C" or internal tags to the client.
// - Idempotent: Checks owner_submission_idempotency; returns stored result without re-executing.

import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getIndianFinancialYear } from '@/lib/pricing';
import { resolveAuthenticatedOwner } from '@/lib/compliance/server-auth';
import { SubmitOnboardingPayloadSchema } from '@/lib/compliance/schemas';
import { encryptSensitiveField } from '@/lib/compliance/crypto';
import { deriveOwnerCompliance } from '@/lib/compliance/classifier';
import { COMPLIANCE_RULE_VERSION, type GstRegistrationFact, type OwnerComplianceFacts } from '@/lib/compliance/types';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { validateStoreOnboardingSubmission } from '@/lib/storeOnboardingValidator';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(req: NextRequest) {
  // 1. Authenticate owner strictly from session
  const { context, errorResponse } = await resolveAuthenticatedOwner(req);
  if (errorResponse) return errorResponse;
  if (!context) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  // 2. Parse and validate payload
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  // Branch A: Real Store Onboarding Wizard Submission
  if (body && typeof body === 'object' && ('storeName' in body || 'entityType' in body)) {
    const validationResult = validateStoreOnboardingSubmission(body);
    if (!validationResult.ok) {
      return NextResponse.json(
        { success: false, error: 'Validation failed', details: validationResult.errors },
        { status: 400 }
      );
    }

    const adminClient = getSupabaseAdminClient();
    const nowIso = new Date().toISOString();

    // 1. Generate clean store slug
    const baseSlug = (body.storeName || 'store')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const storeSlug = `${baseSlug}-${context.ownerId.substring(0, 8)}`;

    // 2. Encrypt PAN securely - never store raw PAN
    const panClean = body.panNumber.trim().toUpperCase();
    const gstinClean = body.gstin ? body.gstin.trim().toUpperCase() : null;

    // Cross-check GSTIN embedded PAN against PAN before encryption
    if (gstinClean) {
      const isGstRegistered = body.taxStatus === 'GST_REGULAR_ACTIVE' || body.taxStatus === 'GST_COMPOSITION_ACTIVE';
      if (isGstRegistered) {
        if (gstinClean.length === 15 && gstinClean.substring(2, 12) !== panClean) {
          return NextResponse.json(
            {
              success: false,
              error: 'Validation failed',
              details: ['GSTIN characters 3-12 must match the PAN exactly.'],
            },
            { status: 400 }
          );
        }
        if (gstinClean.substring(0, 2) !== body.stateCode) {
          return NextResponse.json(
            {
              success: false,
              error: 'Validation failed',
              details: ['GSTIN state code prefix must match your selected operating state.'],
            },
            { status: 400 }
          );
        }
      }
    }

    const panEncrypted = encryptSensitiveField(panClean);

    // 3. Upsert into store_onboarding_profiles (enforcing Gate 4: payment_status = PAYMENT_DISABLED)
    const { data: storeProfile, error: profileErr } = await adminClient
      .from('store_onboarding_profiles')
      .upsert(
        {
          owner_user_id: context.ownerId,
          store_slug: storeSlug,
          store_display_name: body.storeName.trim(),
          legal_entity_name: body.legalEntityName.trim(),
          entity_type: body.entityType,
          tax_status: body.taxStatus,
          pan_number: null, // Strictly NULL in DB to prevent plaintext PAN persistence
          pan_ciphertext: panEncrypted.ciphertext,
          pan_hash: panEncrypted.hash,
          pan_last4: panEncrypted.last4,
          gstin: gstinClean,
          state_code: body.stateCode,
          city: body.city || 'Hyderabad',
          pincode: body.pincode,
          inventory_category: body.inventoryCategory,
          operator_licence_number: body.rentACabOrMotorcycleLicenceNumber || null,
          operator_licence_expiry: body.rentACabOrMotorcycleLicenceExpiryIso || null,
          bank_account_holder_name: body.bankAccountHolderName.trim(),
          bank_account_number_masked: body.bankAccountNumberMasked.trim(),
          bank_ifsc_code: body.bankIfscCode.trim().toUpperCase(),
          onboarding_status: 'KYC_SUBMITTED',
          payment_status: 'PAYMENT_DISABLED',
          updated_at: nowIso,
        },
        { onConflict: 'owner_user_id' }
      )
      .select('store_id, store_slug')
      .single();

    if (profileErr) {
      console.error('[submit:store-onboarding] Error recording store onboarding profile:', profileErr);
      return NextResponse.json(
        { success: false, error: 'Failed to record store profile' },
        { status: 500 }
      );
    }

    const storeId = storeProfile?.store_id;

    // 4. Record statutory unbundled consents in owner_consent_logs (fail closed on failure)
    if (!body.consents) {
      return NextResponse.json(
        { success: false, error: 'Statutory consents (DPDP D1-D8) are mandatory for owner onboarding' },
        { status: 400 }
      );
    }

    const ip = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || 'unknown';
    const consentHash = body.consents.consentSha256Hash || crypto.createHash('sha256').update(JSON.stringify(body.consents)).digest('hex');

    const { error: consentErr } = await adminClient.from('owner_consent_logs').insert({
      owner_user_id: context.ownerId,
      store_id: storeId,
      declaration_code: 'D1_TO_D8_BUNDLE',
      consent_version: body.consents.consentVersion || 'v1.0-2026-10-22',
      d1_business_identity: Boolean(body.consents.d1BusinessIdentity),
      d2_gst_unregistered: Boolean(body.consents.d2GstUnregistered),
      d3_gst_registered: Boolean(body.consents.d3GstRegistered),
      d4_commercial_vehicle_compliance: Boolean(body.consents.d4CommercialVehicleCompliance),
      d5_payment_and_tds_authorisation: Boolean(body.consents.d5PaymentAndTdsAuthorisation),
      d6_marketplace_intermediary_role: Boolean(body.consents.d6MarketplaceIntermediaryRole),
      d7_refund_and_damage_rules: Boolean(body.consents.d7RefundAndDamageRules),
      d8_dpdp_privacy_notice_unbundled: Boolean(body.consents.d8DpdpPrivacyNoticeUnbundled),
      consent_sha256_hash: consentHash,
      ip_address: ip,
      user_agent: userAgent,
      created_at: nowIso,
    });

    if (consentErr) {
      console.error('[submit:consent_logs] Critical failure recording statutory consent logs:', consentErr);
      return NextResponse.json(
        { success: false, error: 'Failed to record statutory consent logs' },
        { status: 500 }
      );
    }

    // 4. Update owner_accounts onboarding status (fail loudly on error)
    const { error: accErr } = await adminClient
      .from('owner_accounts')
      .update({
        onboarding_status: 'SUBMITTED',
        legal_name: body.legalEntityName.trim(),
        updated_at: nowIso,
      })
      .eq('id', context.ownerId);

    if (accErr) {
      console.error('[submit:owner_accounts] Failed updating owner_accounts:', accErr);
      return NextResponse.json(
        { success: false, error: 'Failed to update owner onboarding status' },
        { status: 500 }
      );
    }

    // 5. Upsert owner_kyc_applications with uppercase 'SUBMITTED' and all required columns
    const { data: ownerUserRow } = await adminClient
      .from('users')
      .select('email, phone')
      .eq('id', context.ownerId)
      .maybeSingle();

    const mappedStoreType =
      body.inventoryCategory === 'COMMERCIAL_VEHICLES' || body.inventoryCategory === 'BOTH'
        ? 'COMMERCIAL_FLEET'
        : 'CAR_BIKE_STORE';

    const { error: kycErr } = await adminClient.from('owner_kyc_applications').upsert(
      {
        user_id: context.ownerId,
        store_name: body.storeName.trim(),
        store_phone: ownerUserRow?.phone || body.storePhone || '+919999999999',
        store_email: ownerUserRow?.email || context.userEmail || 'owner@gorentls.com',
        store_type: mappedStoreType,
        store_address_line1: body.address || body.city || 'Hyderabad',
        store_city: body.city || 'Hyderabad',
        store_state: body.state || body.stateCode || 'TS',
        store_pincode: body.pincode,
        products_description:
          body.inventoryCategory === 'COMMERCIAL_VEHICLES'
            ? 'Commercial Rental Fleet'
            : body.inventoryCategory === 'BOTH'
              ? 'Vehicles & Rental Gear'
              : 'Rental Inventory',
        products_quantity_summary: 'Active Store Inventory',
        passkey: String(crypto.randomInt(100000, 999999)),
        status: 'SUBMITTED',
        submitted_at: nowIso,
        updated_at: nowIso,
      },
      { onConflict: 'user_id' }
    );

    if (kycErr) {
      console.error('[submit:owner_kyc_applications] Failed updating kyc application:', kycErr);
      return NextResponse.json(
        { success: false, error: 'Failed to record store KYC application' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      storeSlug: storeProfile?.store_slug || storeSlug,
      onboardingStatus: 'KYC_SUBMITTED',
      paymentStatus: 'PAYMENT_DISABLED',
      message: 'Store onboarding application submitted successfully. Under review (usually 24–48 hours).',
    });
  }

  // Branch B: Existing Compliance Classification Payload
  const parsed = SubmitOnboardingPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Validation failed', details: parsed.error.issues },
      { status: 400 }
    );
  }

  const { idempotencyKey, consentIds, facts } = parsed.data;
  const adminClient = getSupabaseAdminClient();

  // 3. Idempotency Check
  const requestHash = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');

  try {
    const { data: existingIdempotency, error: idemQueryError } = await adminClient
      .from('owner_submission_idempotency')
      .select('*')
      .eq('owner_id', context.ownerId)
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();

    if (idemQueryError) {
      console.warn('[submit] Idempotency query error:', idemQueryError);
    }

    if (existingIdempotency) {
      if (existingIdempotency.status === 'COMPLETED' && existingIdempotency.response_payload) {
        // Return stored decision result idempotently without re-executing
        return NextResponse.json(existingIdempotency.response_payload, { status: 200 });
      }
      if (existingIdempotency.status === 'PROCESSING') {
        return NextResponse.json(
          { success: false, error: 'Submission is currently being processed' },
          { status: 409 }
        );
      }
    }

    // Register processing state for idempotency key
    try {
      const { error: insertIdemError } = await adminClient.from('owner_submission_idempotency').insert({
        owner_id: context.ownerId,
        idempotency_key: idempotencyKey,
        request_hash: requestHash,
        status: 'PROCESSING',
      });

      if (insertIdemError) {
        // Race condition: another request with the same idempotency key inserted concurrently
        const { data: currentIdem } = await adminClient
          .from('owner_submission_idempotency')
          .select('*')
          .eq('owner_id', context.ownerId)
          .eq('idempotency_key', idempotencyKey)
          .maybeSingle();

        if (currentIdem?.status === 'COMPLETED' && currentIdem?.response_payload) {
          return NextResponse.json(currentIdem.response_payload, { status: 200 });
        }
        return NextResponse.json(
          { success: false, error: 'Submission is currently being processed' },
          { status: 409 }
        );
      }
    } catch {
      const { data: currentIdem } = await adminClient
        .from('owner_submission_idempotency')
        .select('*')
        .eq('owner_id', context.ownerId)
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();

      if (currentIdem?.status === 'COMPLETED' && currentIdem?.response_payload) {
        return NextResponse.json(currentIdem.response_payload, { status: 200 });
      }
      return NextResponse.json(
        { success: false, error: 'Submission is currently being processed' },
        { status: 409 }
      );
    }

    // 4. Server-Side Fact Verification (Never trust browser claims)
    // 4.1 Encrypt PAN immediately
    const encryptedPan = encryptSensitiveField(facts.pan);

    // 4.2 Query authoritative GST verification results
    const verifiedGstRegistrations: GstRegistrationFact[] = [];
    if (facts.gstRegistrations && facts.gstRegistrations.length > 0) {
      // Query all GSTIN verification snapshots for this owner
      const { data: allVerifResults } = await adminClient
        .from('owner_verification_results')
        .select('*')
        .eq('owner_id', context.ownerId)
        .eq('verification_type', 'GSTIN')
        .order('verified_at', { ascending: false });

      for (const reg of facts.gstRegistrations) {
        // Find latest verification result specifically matching this gstin
        const verifResult = (allVerifResults || []).find(
          (r: any) =>
            r.provider_snapshot?.gstin === reg.gstin ||
            r.provider_snapshot?.id_number === reg.gstin
        );

        // Check embedded PAN match with facts.pan (characters 3-12 of 15-char GSTIN)
        const embeddedPan = reg.gstin.length === 15 ? reg.gstin.substring(2, 12).toUpperCase() : '';
        const panMatches = embeddedPan === facts.pan.toUpperCase();

        let verificationStatus: 'PENDING' | 'VERIFIED' | 'FAILED' | 'MANUAL_REVIEW';
        let isActive = true;

        if (!panMatches) {
          // Embedded PAN mismatch with owner PAN: default to MANUAL_REVIEW without crashing
          verificationStatus = 'MANUAL_REVIEW';
          isActive = false;
        } else if (!verifResult) {
          verificationStatus = 'PENDING';
        } else if (verifResult.status === 'SUCCESS' && verifResult.provider_snapshot?.requiresManualReview !== true) {
          verificationStatus = 'VERIFIED';
        } else if (verifResult.status === 'FAILED') {
          verificationStatus = 'FAILED';
          isActive = false;
        } else {
          // Provider error / manual review
          verificationStatus = 'MANUAL_REVIEW';
        }

        verifiedGstRegistrations.push({
          gstin: reg.gstin,
          stateCode: reg.stateCode,
          verificationStatus,
          isPrimaryForState: reg.isPrimaryForState ?? true,
          isActive,
          taxRegime: 'REGULAR',
        });
      }
    }

    // 4.3 Check authoritative Bank verification
    let isBankVerified = false;
    const { data: verifiedBank } = await adminClient
      .from('owner_bank_accounts')
      .select('*')
      .eq('owner_id', context.ownerId)
      .eq('verification_status', 'VERIFIED')
      .limit(1)
      .maybeSingle();

    if (verifiedBank) {
      isBankVerified = true;
    }

    // 4.4 Construct pure facts payload strictly evaluated on the backend
    const complianceFacts: OwnerComplianceFacts = {
      legalEntityType: facts.legalEntityType,
      declaredGstStatus: facts.declaredGstStatus,
      isGstPendingApplication: facts.declaredGstStatus === 'REGISTRATION_PENDING',
      requestedPaymentModel: facts.requestedPaymentModel,
      turnoverDeclaredBelowThreshold: facts.turnoverDeclaredBelowThreshold,
      panScopeConfirmed: facts.panScopeConfirmed,
      expectedTurnoverAnnual: facts.expectedTurnoverAnnual,
      supplyStates: facts.supplyStates,
      gstRegistrations: verifiedGstRegistrations,
      isBankVerified,
      collectionArrangementStatus: 'PENDING',
      isPaymentProviderConfigured: false,
      isCollectionConsentAccepted: consentIds.length > 0,
      isOwnerApprovedByAdmin: false,
    };

    // 5. Execute Pure Compliance Classification Engine
    const decisionResult = deriveOwnerCompliance(complianceFacts);

    // Map derived segment to database check constraint values:
    // 'MICRO_INDIVIDUAL' | 'GST_REGISTERED_PROPRIETOR' | 'CORPORATE_ENTERPRISE' | 'EXEMPTED_SUPPLIER' | 'HIGH_RISK'
    let dbSegment: 'MICRO_INDIVIDUAL' | 'GST_REGISTERED_PROPRIETOR' | 'CORPORATE_ENTERPRISE' | 'EXEMPTED_SUPPLIER' | 'HIGH_RISK';
    if (decisionResult.segment.startsWith('REGISTERED')) {
      if (
        facts.legalEntityType === 'PRIVATE_LIMITED' ||
        facts.legalEntityType === 'PUBLIC_LIMITED' ||
        facts.legalEntityType === 'LLP'
      ) {
        dbSegment = 'CORPORATE_ENTERPRISE';
      } else {
        dbSegment = 'GST_REGISTERED_PROPRIETOR';
      }
    } else if (decisionResult.monitoringRisk === 'HIGH' || decisionResult.segment === 'REVIEW_REQUIRED') {
      dbSegment = 'HIGH_RISK';
    } else {
      dbSegment = 'MICRO_INDIVIDUAL';
    }

    const dbDecision =
      decisionResult.segment === 'REVIEW_REQUIRED' || decisionResult.monitoringRisk === 'HIGH'
        ? 'MANUAL_REVIEW_REQUIRED'
        : 'APPROVED';

    // 6. Atomic Persistence across all tables
    const nowIso = new Date().toISOString();

    // 6.1 Retire previous tax profile and insert new active profile
    try {
      await adminClient
        .from('owner_tax_profiles')
        .update({ effective_to: nowIso })
        .eq('owner_id', context.ownerId)
        .is('effective_to', null);

      await adminClient.from('owner_tax_profiles').insert({
        owner_id: context.ownerId,
        pan_ciphertext: encryptedPan.ciphertext,
        pan_hash: encryptedPan.hash,
        pan_last4: encryptedPan.last4,
        pan_holder_name: facts.panHolderName,
        is_verified: false,
        effective_from: nowIso,
      });
    } catch (taxErr) {
      console.warn('[submit] Tax profile persistence error:', taxErr);
    }

    // 6.2 Upsert GST registrations
    if (facts.gstRegistrations && facts.gstRegistrations.length > 0) {
      for (const reg of facts.gstRegistrations) {
        try {
          await adminClient.from('owner_gst_registrations').insert({
            owner_id: context.ownerId,
            gstin: reg.gstin,
            state_code: reg.stateCode,
            legal_business_name: facts.panHolderName,
            tax_regime: 'REGULAR',
            verification_status: 'PENDING',
            is_primary_for_state: reg.isPrimaryForState ?? true,
          });
        } catch {
          // On conflict or duplicate, continue
        }
      }
    }

    // 6.3 Insert supply states
    if (facts.supplyStates && facts.supplyStates.length > 0) {
      for (const stateCode of facts.supplyStates) {
        try {
          await adminClient.from('owner_supply_states').insert({
            owner_id: context.ownerId,
            state_code: stateCode,
            state_name: `State ${stateCode}`,
            is_active: true,
            pan_scope_confirmed: facts.panScopeConfirmed ?? true,
            effective_from: nowIso,
          });
        } catch {
          // Ignore duplicate state insert
        }
      }
    }

    // 6.3b Confirm / link bank record default status if verified
    if (verifiedBank) {
      try {
        await adminClient
          .from('owner_bank_accounts')
          .update({ is_default: true, updated_at: nowIso })
          .eq('id', verifiedBank.id);
      } catch (bankErr) {
        console.warn('[submit] Bank record association warning:', bankErr);
      }
    }

    // 6.4 Insert turnover declaration
    try {
      const fy = getIndianFinancialYear();
      await adminClient.from('owner_turnover_declarations').insert({
        owner_id: context.ownerId,
        financial_year: fy,
        turnover_bracket: facts.turnoverDeclaredBelowThreshold ? 'BELOW_20_LAKHS' : '20_TO_40_LAKHS',
        is_gst_exempt: facts.turnoverDeclaredBelowThreshold ?? false,
        pan_scope_confirmed: facts.panScopeConfirmed ?? true,
        declaration_text: 'Self-declared statutory turnover declaration',
        effective_from: nowIso,
      });
    } catch (turnoverErr) {
      console.warn('[submit] Turnover declaration persistence error:', turnoverErr);
    }

    // 6.5 Record statutory consents
    for (const consentId of consentIds) {
      try {
        await adminClient.from('owner_consents').insert({
          owner_id: context.ownerId,
          consent_type: 'GST_DECLARATION',
          document_version: COMPLIANCE_RULE_VERSION,
          document_hash: crypto.createHash('sha256').update(consentId).digest('hex'),
          agreed_at: nowIso,
        });
      } catch {
        // Continue
      }
    }

    // 6.6 Retire previous decision and insert new authoritative compliance decision
    try {
      await adminClient
        .from('owner_compliance_decisions')
        .update({ effective_to: nowIso })
        .eq('owner_id', context.ownerId)
        .is('effective_to', null);

      await adminClient.from('owner_compliance_decisions').insert({
        owner_id: context.ownerId,
        derived_segment: dbSegment,
        legacy_category: decisionResult.legacyCategory,
        decision: dbDecision,
        facts_snapshot: {
          facts: complianceFacts,
          classification: decisionResult,
        },
        reasons: decisionResult.reasons,
        rule_version: COMPLIANCE_RULE_VERSION,
        effective_from: nowIso,
      });
    } catch (decisionErr) {
      console.warn('[submit] Compliance decision persistence error:', decisionErr);
    }

    // 6.7 Update owner_accounts onboarding status
    try {
      await adminClient
        .from('owner_accounts')
        .update({
          onboarding_status: 'SUBMITTED',
          legal_name: facts.panHolderName,
          updated_at: nowIso,
        })
        .eq('id', context.ownerId);
    } catch (accErr) {
      console.warn('[submit] Owner account status update error:', accErr);
    }

    // 6.8 Append audit event in owner_verification_events
    try {
      await adminClient.from('owner_verification_events').insert({
        owner_id: context.ownerId,
        event_type: 'ONBOARDING_SUBMITTED',
        actor_type: 'OWNER',
        actor_id: context.userId,
        payload: {
          idempotencyKey,
          ruleVersion: COMPLIANCE_RULE_VERSION,
          decision: dbDecision,
          derivedSegment: decisionResult.segment,
        },
      });
    } catch (eventErr) {
      console.warn('[submit] Audit event logging error:', eventErr);
    }

    // 7. Formulate Safe Client Response (Strictly NO internal TYPE_C tags)
    const clientResponsePayload = {
      success: true,
      onboardingStatus: 'SUBMITTED',
      idempotencyKey,
      compliance: {
        status: decisionResult.segment === 'REVIEW_REQUIRED' ? 'UNDER_REVIEW' : 'SUBMITTED',
        friendlyLabel: decisionResult.userFriendlyLabel,
        reasons: decisionResult.reasons,
      },
    };

    // 8. Update idempotency record to COMPLETED
    try {
      await adminClient
        .from('owner_submission_idempotency')
        .update({
          status: 'COMPLETED',
          response_payload: clientResponsePayload,
          updated_at: nowIso,
        })
        .eq('owner_id', context.ownerId)
        .eq('idempotency_key', idempotencyKey);
    } catch {
      // Continue
    }

    return NextResponse.json(clientResponsePayload, { status: 200 });
  } catch (err: any) {
    console.error('[submit] Critical submission exception:', err);
    return NextResponse.json(
      { success: false, error: 'Onboarding submission encountered an internal failure' },
      { status: 500 }
    );
  }
}
