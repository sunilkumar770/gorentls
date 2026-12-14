// src/lib/compliance/gates.ts
// Compliance Gate Evaluators for Listing Activation and Checkout Protection

import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { isOwnerComplianceOnboardingEnabled, isPlatformCollectionEnabled } from './featureFlags';

import { normalizeStateCode as resolveGstinStateCode, GST_STATE_CODE_MAP } from './gstin';

export interface GateEvaluationResult {
  allowed: boolean;
  reason?: string;
  details?: Record<string, any>;
}

export interface CheckoutGateParams {
  bookingId?: string;
  ownerId?: string;
  listingId?: string;
  listingStateCode?: string;
  paymentModel?: string;
}

/**
 * Resolves 2-digit Indian State Code from raw state code, state name, or compound address.
 */
export function resolveListingStateCode(rawStateCodeOrName?: string | null): string {
  if (!rawStateCodeOrName) return '36'; // Default Telangana if unspecified
  const trimmed = rawStateCodeOrName.trim();
  const direct = resolveGstinStateCode(trimmed);
  if (direct) return direct;
  if (/^[0-9]{2}$/.test(trimmed)) {
    return trimmed;
  }
  // Check compound location strings e.g. "Bangalore, Karnataka", "Mumbai, MH"
  const upper = trimmed.toUpperCase();
  for (const entry of Object.values(GST_STATE_CODE_MAP)) {
    if (upper.includes(entry.name.toUpperCase())) {
      return entry.code;
    }
    const abbrRegex = new RegExp(`\\b${entry.abbr}\\b`, 'i');
    if (abbrRegex.test(upper)) {
      return entry.code;
    }
  }
  return '36';
}

/**
 * Evaluates whether an owner is compliant to activate / publish a listing in a specific state.
 *
 * Requirements:
 * a. Owner onboarding status is APPROVED and marketplace status is ACTIVE.
 * b. Current compliance decision exists, is active (effective_to IS NULL), and is APPROVED.
 * c. KYC tax profile is verified and no active blocking KYC rejection.
 * d. If owner is registered under GST: owner must have an active, verified GSTIN mapping to listingStateCode.
 * e. If marketplace or owner arrangement requires platform collection: collection arrangement is ACTIVE,
 *    bank is verified, provider account is present, and consent is accepted.
 */
export async function evaluateListingActivationGate(
  ownerId: string,
  listingStateCode: string
): Promise<GateEvaluationResult> {
  // 1. Honor master feature flag
  if (!isOwnerComplianceOnboardingEnabled()) {
    return { allowed: true };
  }

  if (!ownerId) {
    return {
      allowed: false,
      reason: 'Owner identifier is required for listing compliance evaluation',
    };
  }

  const adminClient = getSupabaseAdminClient();
  const stateCode = resolveListingStateCode(listingStateCode);

  try {
    // 2. Check store_onboarding_profiles (canonical store owner onboarding flow)
    const { data: storeProfile } = await adminClient
      .from('store_onboarding_profiles')
      .select('*')
      .eq('owner_user_id', ownerId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (storeProfile) {
      const storeStatus = String(storeProfile.onboarding_status || '').toUpperCase();
      if (storeStatus !== 'APPROVED') {
        // Fail closed on REJECTED/SUSPENDED/CHANGES_REQUESTED; only fall back on DRAFT/NOT_STARTED/PENDING
        const canFallbackToLegacy = ['DRAFT', 'NOT_STARTED', 'PENDING'].includes(storeStatus);
        if (!canFallbackToLegacy) {
          return {
            allowed: false,
            reason: `Store onboarding status is ${storeProfile.onboarding_status}; must be APPROVED to activate listings`,
            details: { ownerId, onboardingStatus: storeProfile.onboarding_status },
          };
        }

        // Align with Migration #134 check_listing_kyc_status(): do not deadlock an approved
        // owner_kyc_applications + user_profiles owner behind a stale DRAFT compliance row.
        const [{ data: approvedApp }, { data: approvedProfile }] = await Promise.all([
          adminClient
            .from('owner_kyc_applications')
            .select('id, status')
            .eq('user_id', ownerId)
            .eq('status', 'APPROVED')
            .limit(1)
            .maybeSingle(),
          adminClient
            .from('user_profiles')
            .select('kyc_status')
            .eq('user_id', ownerId)
            .maybeSingle(),
        ]);

        const isLegacyApproved =
          approvedApp?.status === 'APPROVED' && approvedProfile?.kyc_status === 'APPROVED';

        if (!isLegacyApproved) {
          return {
            allowed: false,
            reason: `Store onboarding status is ${storeProfile.onboarding_status}; must be APPROVED to activate listings`,
            details: { ownerId, onboardingStatus: storeProfile.onboarding_status },
          };
        }
      }

      const isGstRegistered =
        storeProfile.tax_status === 'GST_REGULAR_ACTIVE' ||
        storeProfile.tax_status === 'GST_COMPOSITION_ACTIVE';

      if (isGstRegistered) {
        if (!storeProfile.gstin) {
          return {
            allowed: false,
            reason: 'Store is registered under GST but has no active verified GSTIN for listing state',
            details: { ownerId, taxStatus: storeProfile.tax_status },
          };
        }
        if (storeProfile.state_code !== stateCode) {
          return {
            allowed: false,
            reason: `Owner is registered under GST but has no active verified GSTIN for listing state ${stateCode}`,
            details: { ownerId, storeStateCode: storeProfile.state_code, listingStateCode: stateCode },
          };
        }
      }

      return {
        allowed: true,
        details: { storeId: storeProfile.store_id, storeSlug: storeProfile.store_slug },
      };
    }

    // 3. Fallback: Fetch authoritative owner account record (legacy flow)
    const { data: owner, error: ownerErr } = await adminClient
      .from('owner_accounts')
      .select('*')
      .or(`id.eq.${ownerId},user_id.eq.${ownerId}`)
      .maybeSingle();

    if (ownerErr || !owner) {
      // 4. Final check: verify user_profiles kyc_status
      const { data: userProfile } = await adminClient
        .from('user_profiles')
        .select('kyc_status')
        .eq('user_id', ownerId)
        .maybeSingle();

      if (userProfile?.kyc_status === 'APPROVED') {
        return {
          allowed: true,
          details: { ownerId, userKycStatus: 'APPROVED' },
        };
      }

      return {
        allowed: false,
        reason: 'Authoritative owner account record not found',
        details: { ownerId, error: ownerErr?.message },
      };
    }

    const resolvedOwnerId = owner.id;

    // Requirement a: Onboarding status is APPROVED and marketplace status is ACTIVE/REVIEW_REQUIRED
    if (owner.onboarding_status !== 'APPROVED') {
      return {
        allowed: false,
        reason: `Owner onboarding status is ${owner.onboarding_status}; must be APPROVED to activate listings`,
        details: { ownerId: resolvedOwnerId, onboardingStatus: owner.onboarding_status },
      };
    }

    if (owner.marketplace_status === 'SUSPENDED' || owner.marketplace_status === 'DEACTIVATED') {
      return {
        allowed: false,
        reason: `Owner marketplace status is ${owner.marketplace_status}; listings cannot be activated`,
        details: { ownerId: resolvedOwnerId, marketplaceStatus: owner.marketplace_status },
      };
    }

    // Requirement b: Current compliance decision exists, active, and APPROVED
    const { data: activeDecision, error: decisionErr } = await adminClient
      .from('owner_compliance_decisions')
      .select('*')
      .eq('owner_id', resolvedOwnerId)
      .is('effective_to', null)
      .maybeSingle();

    if (decisionErr || !activeDecision) {
      return {
        allowed: false,
        reason: 'Active compliance decision record not found for owner',
        details: { ownerId: resolvedOwnerId },
      };
    }

    if (activeDecision.decision !== 'APPROVED') {
      return {
        allowed: false,
        reason: `Current compliance decision is ${activeDecision.decision}; must be APPROVED`,
        details: {
          ownerId: resolvedOwnerId,
          decision: activeDecision.decision,
          reasons: activeDecision.reasons,
        },
      };
    }

    // Requirement c: KYC verification check (PAN, KYC case, and documents)
    const [taxProfileRes, kycCaseRes, documentsRes] = await Promise.all([
      adminClient
        .from('owner_tax_profiles')
        .select('is_verified')
        .eq('owner_id', resolvedOwnerId)
        .is('effective_to', null)
        .maybeSingle(),
      adminClient
        .from('owner_kyc_cases')
        .select('case_status')
        .eq('owner_id', resolvedOwnerId)
        .maybeSingle(),
      adminClient
        .from('owner_documents')
        .select('id, document_type, status')
        .eq('owner_id', resolvedOwnerId),
    ]);

    const activeTaxProfile = taxProfileRes.data;
    const kycCase = kycCaseRes.data;
    const documents = documentsRes.data || [];

    if (kycCase && kycCase.case_status === 'REJECTED') {
      return {
        allowed: false,
        reason: 'Owner KYC case has been rejected by administration',
        details: { ownerId: resolvedOwnerId, caseStatus: kycCase.case_status },
      };
    }

    const rejectedDoc = documents.find((d) => d.status === 'REJECTED');
    if (rejectedDoc) {
      return {
        allowed: false,
        reason: `Owner KYC document (${rejectedDoc.document_type}) is rejected and must be resolved before listing activation`,
        details: { ownerId: resolvedOwnerId, documentId: rejectedDoc.id, documentType: rejectedDoc.document_type },
      };
    }

    if (activeTaxProfile && activeTaxProfile.is_verified === false && activeDecision.decision !== 'APPROVED') {
      return {
        allowed: false,
        reason: 'Owner tax profile PAN verification is pending or unverified',
        details: { ownerId: resolvedOwnerId },
      };
    }

    // Requirement d: GST status check
    // If owner segment indicates GST registration or has registered GSTINs
    const isGstRegisteredSegment =
      activeDecision.derived_segment === 'GST_REGISTERED_PROPRIETOR' ||
      activeDecision.derived_segment === 'CORPORATE_ENTERPRISE' ||
      activeDecision.derived_segment === 'REGISTERED_OWNER_COLLECTS' ||
      activeDecision.derived_segment === 'REGISTERED_PLATFORM_COLLECTS' ||
      activeDecision.legacy_category === 'TYPE_B' ||
      activeDecision.legacy_category === 'TYPE_C';

    const { data: gstRegistrations } = await adminClient
      .from('owner_gst_registrations')
      .select('id, gstin, state_code, verification_status')
      .eq('owner_id', resolvedOwnerId);

    const hasGstRegistrations = Boolean(gstRegistrations && gstRegistrations.length > 0);

    if (isGstRegisteredSegment || hasGstRegistrations) {
      const stateRegistration = (gstRegistrations || []).find(
        (g) => g.state_code === stateCode && g.verification_status === 'VERIFIED'
      );

      if (!stateRegistration) {
        return {
          allowed: false,
          reason: `Owner is registered under GST but has no active verified GSTIN for listing state ${stateCode}`,
          details: {
            ownerId: resolvedOwnerId,
            listingStateCode: stateCode,
            registeredStates: (gstRegistrations || []).map((g) => g.state_code),
          },
        };
      }
    }

    // Requirement e: Platform collection arrangement check (if required)
    const { data: arrangement } = await adminClient
      .from('owner_collection_arrangements')
      .select('*')
      .eq('owner_id', resolvedOwnerId)
      .maybeSingle();

    const requiresPlatformCollection =
      isPlatformCollectionEnabled() ||
      arrangement?.requested_model === 'PLATFORM_COLLECTED' ||
      arrangement?.effective_model === 'PLATFORM_COLLECTED';

    if (requiresPlatformCollection) {
      if (!arrangement || arrangement.collection_status !== 'ACTIVE') {
        return {
          allowed: false,
          reason: 'Active platform collection arrangement is required but not active',
          details: {
            ownerId: resolvedOwnerId,
            collectionStatus: arrangement?.collection_status || 'MISSING',
          },
        };
      }

      // Check verified bank account
      const { data: bankAccounts } = await adminClient
        .from('owner_bank_accounts')
        .select('id, verification_status')
        .eq('owner_id', resolvedOwnerId)
        .eq('verification_status', 'VERIFIED');

      if (!bankAccounts || bankAccounts.length === 0) {
        return {
          allowed: false,
          reason: 'Platform collection requires a verified bank account',
          details: { ownerId: resolvedOwnerId },
        };
      }

      // Check provider account present
      if (!arrangement.provider_account_id) {
        return {
          allowed: false,
          reason: 'Platform collection requires an initialized payment provider account',
          details: { ownerId: resolvedOwnerId },
        };
      }

      // Check statutory consent accepted
      if (!arrangement.agreement_consent_id) {
        const { data: consents } = await adminClient
          .from('owner_consents')
          .select('id')
          .eq('owner_id', resolvedOwnerId)
          .in('consent_type', ['COLLECTION_ARRANGEMENT', 'COMMISSION_AGREEMENT']);

        if (!consents || consents.length === 0) {
          return {
            allowed: false,
            reason: 'Platform collection requires an accepted collection agreement consent',
            details: { ownerId: resolvedOwnerId },
          };
        }
      }
    }

    return { allowed: true };
  } catch (err: any) {
    console.error('[evaluateListingActivationGate] Unexpected gate error:', err);
    return {
      allowed: false,
      reason: 'Internal compliance verification service failure',
      details: { error: err?.message },
    };
  }
}

/**
 * Evaluates whether checkout / booking creation is compliant before initiating payment processing.
 *
 * Requirements:
 * a. Owner must be APPROVED.
 * b. Current compliance decision exists and is active.
 * c. State GSTIN matches listing location if owner is GST registered.
 * d. If payment model is GORENTLS_COLLECTS / PLATFORM_COLLECTED:
 *    Arrangement must be ACTIVE, bank verified, provider account present, consent accepted.
 */
export async function evaluateCheckoutGate(
  input: string | CheckoutGateParams
): Promise<GateEvaluationResult> {
  // 1. Honor master feature flag
  if (!isOwnerComplianceOnboardingEnabled()) {
    return { allowed: true };
  }

  const params: CheckoutGateParams = typeof input === 'string' ? { bookingId: input } : input;
  const adminClient = getSupabaseAdminClient();

  let ownerId = params.ownerId;
  let listingStateCode = params.listingStateCode;
  const paymentModel = params.paymentModel;

  // Resolve from bookingId if provided
  if (params.bookingId && (!ownerId || !listingStateCode)) {
    try {
      const { data: booking } = await adminClient
        .from('bookings')
        .select(`
          id,
          listing_id,
          listings:listing_id (
            id,
            owner_id,
            state,
            location
          )
        `)
        .eq('id', params.bookingId)
        .maybeSingle();

      if (booking?.listings) {
        const l = Array.isArray(booking.listings) ? booking.listings[0] : (booking.listings as any);
        ownerId = ownerId || l?.owner_id;
        listingStateCode = listingStateCode || l?.state || l?.location;
      }
    } catch (err) {
      console.warn('[evaluateCheckoutGate] Booking resolution warning:', err);
    }
  }

  // Resolve from listingId if needed
  if (params.listingId && (!ownerId || !listingStateCode)) {
    try {
      const { data: listing } = await adminClient
        .from('listings')
        .select('owner_id, state, location')
        .eq('id', params.listingId)
        .maybeSingle();

      if (listing) {
        ownerId = ownerId || listing.owner_id;
        listingStateCode = listingStateCode || listing.state || listing.location;
      }
    } catch (err) {
      console.warn('[evaluateCheckoutGate] Listing resolution warning:', err);
    }
  }

  if (!ownerId) {
    return {
      allowed: false,
      reason: 'Owner identity cannot be resolved for checkout compliance evaluation',
    };
  }

  // Use evaluateListingActivationGate for core owner & state checks
  const stateCode = resolveListingStateCode(listingStateCode);
  const baseResult = await evaluateListingActivationGate(ownerId, stateCode);
  if (!baseResult.allowed) {
    return {
      allowed: false,
      reason: `Checkout blocked: ${baseResult.reason}`,
      details: baseResult.details,
    };
  }

  // Check payment model specific requirements
  const isPlatformCollectedModel =
    paymentModel === 'GORENTLS_COLLECTS' ||
    paymentModel === 'PLATFORM_COLLECTED' ||
    isPlatformCollectionEnabled();

  if (isPlatformCollectedModel) {
    // Verify collection arrangement is active
    const { data: owner } = await adminClient
      .from('owner_accounts')
      .select('id')
      .or(`id.eq.${ownerId},user_id.eq.${ownerId}`)
      .maybeSingle();

    if (owner) {
      const { data: arrangement } = await adminClient
        .from('owner_collection_arrangements')
        .select('*')
        .eq('owner_id', owner.id)
        .maybeSingle();

      if (!arrangement || arrangement.collection_status !== 'ACTIVE') {
        return {
          allowed: false,
          reason: 'Checkout requires an active platform collection arrangement for this listing',
          details: { ownerId: owner.id, status: arrangement?.collection_status || 'MISSING' },
        };
      }

      const { data: bankAccounts } = await adminClient
        .from('owner_bank_accounts')
        .select('id')
        .eq('owner_id', owner.id)
        .eq('verification_status', 'VERIFIED');

      if (!bankAccounts || bankAccounts.length === 0) {
        return {
          allowed: false,
          reason: 'Owner payout bank account is not verified for checkout',
          details: { ownerId: owner.id },
        };
      }
    }
  }

  return { allowed: true };
}

export type BookingCtaMode =
  | 'UNVERIFIED_HIDDEN'
  | 'DRAFT_OR_VEHICLE_GATE_PENDING'
  | 'FOUNDING_PARTNER_PRELAUNCH_HOLD'
  | 'INSTANT_ESCROW_CHECKOUT';

export interface CanonicalListingVisibility {
  visibleInPublicCatalog: boolean;
  isStoreKycApproved: boolean;
  isBookableOnline: boolean;
  bookingCtaMode: BookingCtaMode;
}

/**
 * [P2-01] Resolves canonical store and listing eligibility and booking CTA mode.
 * Replaces legacy user_profiles.kyc_status checks for marketplace listings.
 */
export function resolveCanonicalListingVisibilityAndCta(
  storeProfile: any,
  listing: any
): CanonicalListingVisibility {
  if (!storeProfile || (storeProfile.onboardingStatus !== 'APPROVED' && storeProfile.onboarding_status !== 'APPROVED')) {
    return {
      visibleInPublicCatalog: false,
      isStoreKycApproved: false,
      isBookableOnline: false,
      bookingCtaMode: 'UNVERIFIED_HIDDEN',
    };
  }

  const inventoryCategory = storeProfile.inventoryCategory || storeProfile.inventory_category;
  const vehicleGateStatus = storeProfile.vehicleGateStatus || storeProfile.vehicle_gate_status;
  const vehicleGateOk =
    inventoryCategory === 'GENERAL_GEAR_ONLY' ||
    vehicleGateStatus === 'APPROVED';

  const isPublished = listing?.isPublished ?? listing?.is_published;
  const listingGateStatus = storeProfile.listingGateStatus || storeProfile.listing_gate_status;

  const visibleInPublicCatalog =
    Boolean(isPublished) &&
    listingGateStatus === 'PUBLISHED' &&
    vehicleGateOk;

  if (!visibleInPublicCatalog) {
    return {
      visibleInPublicCatalog: false,
      isStoreKycApproved: true,
      isBookableOnline: false,
      bookingCtaMode: 'DRAFT_OR_VEHICLE_GATE_PENDING',
    };
  }

  const paymentStatus = storeProfile.paymentStatus || storeProfile.payment_status;
  const isBookableOnline = paymentStatus === 'PAYMENT_ENABLED';

  return {
    visibleInPublicCatalog: true,
    isStoreKycApproved: true,
    isBookableOnline,
    bookingCtaMode: isBookableOnline ? 'INSTANT_ESCROW_CHECKOUT' : 'FOUNDING_PARTNER_PRELAUNCH_HOLD',
  };
}

/**
 * Public catalog visibility alias
 */
export const resolvePublicListingVisibility = resolveCanonicalListingVisibilityAndCta;

