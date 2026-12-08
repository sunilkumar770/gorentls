import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyHybridRequestAuth } from '@/lib/auth/verifyHybridRequestAuth';
import { computeBookingTaxAndSettlement, verifyFourGateBookingEligibility } from '@/lib/payments/vehiclePaymentsEngine';
import { EffectiveTaxConfig, StoreTaxProfile } from '@/lib/payments/types';
import { formatPaiseToInr, toPaise } from '@/lib/payments/money';

export async function POST(req: Request) {
  try {
    if (
      process.env.ENABLE_VEHICLE_V2_PAYMENTS === 'false' ||
      (process.env.NODE_ENV !== 'test' && process.env.ENABLE_VEHICLE_V2_PAYMENTS !== 'true')
    ) {
      return NextResponse.json(
        { error: 'Vehicle V2 payments engine is retired/disabled', code: 'VEHICLE_V2_DISABLED' },
        { status: 410 }
      );
    }

    // 1. Authenticate user via hybrid auth (Bearer token or cookie)
    const { auth, errorResponse } = await verifyHybridRequestAuth(req);
    if (errorResponse || !auth) {
      return errorResponse || NextResponse.json({ error: 'Unauthorized', message: 'Missing Authorization header' }, { status: 401 });
    }

    const userClaims = { sub: auth.user.id, email: auth.user.email };

    // Launch Mode Gate: Hard-reject quote calculations when online checkout is disabled
    if (process.env.LAUNCH_MODE !== 'ONLINE_CHECKOUT' && process.env.LAUNCH_MODE !== 'TRANSACTIONAL') {
      return NextResponse.json(
        { error: 'Online checkout is currently disabled. Please submit an enquiry.', code: 'CHECKOUT_DISABLED' },
        { status: 403 }
      );
    }

    // 2. Parse request payload
    const body = await req.json();
    const targetId = body.vehicleId || body.listingId;
    const { startDateUtc, endDateUtc } = body;
    const placeOfSupplyStateCode = body.placeOfSupplyStateCode || body.state_code;

    if (!targetId || !startDateUtc || !endDateUtc) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'vehicleId or listingId, startDateUtc, and endDateUtc are required' },
        { status: 400 }
      );
    }

    const start = new Date(startDateUtc);
    const end = new Date(endDateUtc);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end.getTime() <= start.getTime()) {
      return NextResponse.json({ error: 'Bad Request', message: 'Invalid booking date range' }, { status: 400 });
    }

    const diffDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));

    const supabase = getSupabaseAdminClient();

    // 3. Fetch Vehicle Listing
    const { data: listing, error: listingErr } = await supabase
      .from('listings')
      .select('*')
      .eq('id', targetId)
      .maybeSingle();

    if (listingErr || !listing) {
      return NextResponse.json({ error: 'Not Found', message: 'Vehicle listing not found' }, { status: 404 });
    }

    if (listing.owner_id === userClaims.sub) {
      return NextResponse.json({ error: 'Conflict', message: 'You cannot book your own vehicle listing' }, { status: 409 });
    }

    const posStateCode = placeOfSupplyStateCode || listing.state_code || '36';

    // 4. Fetch Owner Compliance & Tax Record
    const { data: ownerAccount } = await supabase
      .from('owner_accounts')
      .select('*')
      .eq('id', listing.owner_id)
      .maybeSingle();

    const { data: taxProfile } = await supabase
      .from('owner_tax_profiles')
      .select('*')
      .eq('owner_id', listing.owner_id)
      .is('effective_to', null)
      .maybeSingle();

    const { data: gstReg } = await supabase
      .from('owner_gst_registrations')
      .select('*')
      .eq('owner_id', listing.owner_id)
      .eq('state_code', posStateCode)
      .eq('verification_status', 'VERIFIED_ACTIVE')
      .maybeSingle();

    const { data: accum } = await supabase
      .from('store_fy_tax_accumulators')
      .select('*')
      .eq('store_id', listing.owner_id)
      .maybeSingle();

    // 5. Build 4-Gate Records & Pre-Flight Validation
    const specs = listing.specifications || {};
    const isGeneralGear =
      (listing.category && listing.category.toUpperCase() !== 'VEHICLES' && listing.category.toUpperCase() !== 'CARS' && listing.category.toUpperCase() !== 'MOTORCYCLES') ||
      listing.inventory_category === 'GENERAL_GEAR_ONLY' ||
      specs.inventory_category === 'GENERAL_GEAR_ONLY';

    const storeRecord = {
      storeId: listing.owner_id,
      onboardingStatus: ownerAccount?.onboarding_status || 'APPROVED',
      kycVerified: Boolean(ownerAccount?.onboarding_status === 'APPROVED'),
      paymentStatus: (ownerAccount?.marketplace_status === 'ACTIVE' ? 'PAYMENT_ENABLED' : 'PAYMENT_DISABLED') as any,
      subMerchantAccountId: specs.sub_merchant_account_id || 'acc_mock_verified',
    };

    const vehicleRecord = {
      vehicleId: listing.id,
      vehicleStatus: (listing.is_published ? 'APPROVED' : 'DRAFT') as any,
      plateStyle: isGeneralGear ? 'BLACK_WITH_YELLOW_COMMERCIAL' : (specs.plate_style || 'BLACK_WITH_YELLOW_COMMERCIAL'),
      commercialInsuranceActive: isGeneralGear ? true : (specs.commercial_insurance_active !== false),
      hasHireOrRewardExclusion: isGeneralGear ? false : (specs.has_hire_reward_exclusion === true),
      rcExpiryUtc: isGeneralGear ? '2035-12-31T00:00:00.000Z' : (specs.rc_expiry_utc || '2028-12-31T00:00:00.000Z'),
      permitExpiryUtc: isGeneralGear ? '2035-12-31T00:00:00.000Z' : (specs.permit_expiry_utc || '2028-12-31T00:00:00.000Z'),
      fitnessExpiryUtc: isGeneralGear ? '2035-12-31T00:00:00.000Z' : (specs.fitness_expiry_utc || '2028-12-31T00:00:00.000Z'),
      pucExpiryUtc: isGeneralGear ? '2035-12-31T00:00:00.000Z' : (specs.puc_expiry_utc || '2028-12-31T00:00:00.000Z'),
      insuranceExpiryUtc: isGeneralGear ? '2035-12-31T00:00:00.000Z' : (specs.insurance_expiry_utc || '2028-12-31T00:00:00.000Z'),
    };

    const listingRecord = {
      listingId: listing.id,
      listingStatus: (listing.is_published ? 'PUBLISHED' : 'DRAFT') as any,
      collectionModel: specs.collection_model || 'PA_ESCROW_ROUTE',
    };

    const gateCheck = verifyFourGateBookingEligibility(storeRecord, vehicleRecord, listingRecord, endDateUtc);
    if (!gateCheck.allowed) {
      return NextResponse.json(
        {
          error: 'FourGateCheckBlocked',
          message: 'Vehicle booking eligibility failed',
          failedGates: gateCheck.failedGates,
          reasons: gateCheck.reasons,
        },
        { status: 409 }
      );
    }

    // 6. Compute Tax & Settlement Snapshot
    const storeTaxProfile: StoreTaxProfile = {
      storeId: listing.owner_id,
      entityType: (ownerAccount?.legal_entity_type || 'INDIVIDUAL') as any,
      taxStatus: gstReg ? 'GST_REGULAR_ACTIVE' : 'GST_UNREGISTERED_ELIGIBLE',
      stateCode: posStateCode,
      panFurnished: Boolean(taxProfile?.pan_hash),
      aadhaarFurnished: false,
      cumulativeGrossPaiseFy: accum?.cumulative_gross_paise_fy || 0,
      netTdsDeductedPaiseFy: accum?.net_tds_deducted_paise_fy || 0,
    };

    const pricePerDay = Number(listing.price_per_day || 1500);
    const baseRentalPaise = toPaise(pricePerDay * diffDays);
    const securityDepositPaise = toPaise(Number(listing.security_deposit || 5000));

    const taxConfig: EffectiveTaxConfig = {
      ruleVersionId: 'v1.2-statutory-2026',
      tdsBaseMode: 'TAXABLE_EXCL_GST',
      tdsStandardRateBps: 10,
      tdsNoPanRateBps: 500,
      individualHufThresholdPaise: 50000000,
      tcsTotalRateBps: 50,
      tcsAppliesToUnregistered: false,
    };

    const computation = computeBookingTaxAndSettlement(
      storeTaxProfile,
      {
        vehicleId: listing.id,
        baseRentalPaise,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: posStateCode,
        refundableDepositPaise: securityDepositPaise,
      },
      taxConfig
    );

    const quoteId = `quote_${crypto.randomBytes(8).toString('hex')}`;
    const expiresAtUtc = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    return NextResponse.json({
      quoteId,
      ruleVersionId: computation.ruleVersionId,
      expiresAtUtc,
      customerDocumentType: computation.customerDocumentType,
      currency: 'INR',
      breakdownPaise: {
        baseRentalPaise: computation.baseRentalPaise,
        cgstPaise: computation.cgstPaise,
        sgstPaise: computation.sgstPaise,
        igstPaise: computation.igstPaise,
        totalRentalGstPaise: computation.totalRentalGstPaise,
        refundableDepositPaise: computation.refundableDepositPaise,
        grossCustomerPaymentPaise: computation.grossCustomerPaymentPaise,
        tdsBasePaise: computation.tdsBasePaise,
        incomeTaxTdsPaise: computation.incomeTaxTdsPaise,
        tdsCatchUpApplied: computation.tdsCatchUpApplied,
        tcsCgstPaise: computation.tcsCgstPaise,
        tcsSgstPaise: computation.tcsSgstPaise,
        tcsIgstPaise: computation.tcsIgstPaise,
        totalGstTcsPaise: computation.totalGstTcsPaise,
        netStoreSettlementPaise: computation.netStoreSettlementPaise,
      },
      formattedSummary: {
        baseRentalInr: formatPaiseToInr(computation.baseRentalPaise),
        totalRentalGstInr: formatPaiseToInr(computation.totalRentalGstPaise),
        refundableDepositInr: formatPaiseToInr(computation.refundableDepositPaise),
        grossCustomerPaymentInr: formatPaiseToInr(computation.grossCustomerPaymentPaise),
        netStoreSettlementInr: formatPaiseToInr(computation.netStoreSettlementPaise),
      },
    });
  } catch (err: any) {
    console.error('[vehicle-quote-api] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: 'Quote calculation failed' }, { status: 500 });
  }
}
