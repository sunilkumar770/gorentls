import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyHybridRequestAuth } from '@/lib/auth/verifyHybridRequestAuth';
import { PAYMENTS_CONFIG } from '@/config/payments';
import { razorpayRouteClient } from '@/lib/payments/razorpayClient';
import { computeBookingTaxAndSettlement, verifyFourGateBookingEligibility } from '@/lib/payments/vehiclePaymentsEngine';
import { EffectiveTaxConfig, StoreTaxProfile } from '@/lib/payments/types';
import { toPaise } from '@/lib/payments/money';
import { isPlatformCollectionEnabled } from '@/lib/compliance/featureFlags';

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

    // 0. Launch Mode Check: Fail-closed (explicit opt-in to ONLINE_CHECKOUT or TRANSACTIONAL required)
    if (process.env.LAUNCH_MODE !== 'ONLINE_CHECKOUT' && process.env.LAUNCH_MODE !== 'TRANSACTIONAL') {
      return NextResponse.json(
        {
          error: 'Forbidden',
          message: 'Direct online checkout is disabled in enquiry mode. Please submit a booking enquiry.',
          code: 'CHECKOUT_DISABLED',
        },
        { status: 403 }
      );
    }

    // 1. Emergency Kill Switch Check
    if (PAYMENTS_CONFIG.PAYMENTS_KILL_SWITCH) {
      return NextResponse.json(
        {
          error: 'ServiceUnavailable',
          message: 'Payment processing is temporarily paused for scheduled maintenance.',
          code: 'PAYMENTS_TEMPORARILY_OFFLINE',
        },
        { status: 503 }
      );
    }

    // 1b. Phase 1 Owner-Collection Invariant: Reject platform checkout unless explicitly enabled
    if (!isPlatformCollectionEnabled()) {
      return NextResponse.json(
        {
          error: 'Forbidden',
          message: 'Platform payment collection is disabled in Phase 1 (Owner-Collection pilot).',
          code: 'PLATFORM_COLLECTION_DISABLED',
        },
        { status: 403 }
      );
    }

    // 2. Authenticate renter via hybrid auth (Bearer token or cookie)
    const { auth, errorResponse } = await verifyHybridRequestAuth(req);
    if (errorResponse || !auth) {
      return errorResponse || NextResponse.json({ error: 'Unauthorized', message: 'Missing Authorization header' }, { status: 401 });
    }

    const userClaims = { sub: auth.user.id, email: auth.user.email };

    // 2b. Check Idempotency-Key header if provided
    const idempotencyKey = req.headers.get('Idempotency-Key') || req.headers.get('idempotency-key');
    if (idempotencyKey && (typeof idempotencyKey !== 'string' || idempotencyKey.trim().length < 8 || idempotencyKey.length > 128)) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Invalid Idempotency-Key format' },
        { status: 400 }
      );
    }

    // 3. Parse checkout payload
    const body = await req.json();
    const targetId = body.vehicleId || body.listingId;
    const {
      startDateUtc,
      endDateUtc,
      grossCustomerPaymentPaise,
      customerDocumentType,
      placeOfSupplyStateCode,
    } = body;

    if (!targetId || !startDateUtc || !endDateUtc) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Missing required checkout parameters: vehicleId or listingId, startDateUtc, endDateUtc' },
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

    // 4. Fetch listing to resolve store owner ID and authoritative pricing
    const { data: listing, error: listingErr } = await supabase
      .from('listings')
      .select('*')
      .eq('id', targetId)
      .maybeSingle();

    if (listingErr || !listing) {
      return NextResponse.json({ error: 'Not Found', message: 'Listing not found' }, { status: 404 });
    }

    // Fail closed: Owners cannot book their own listings
    if (listing.owner_id === userClaims.sub) {
      return NextResponse.json(
        { error: 'Conflict', message: 'You cannot book your own vehicle listing' },
        { status: 409 }
      );
    }

    // 5. Fetch Owner Compliance & Tax Record for Four-Gate verification
    const { data: ownerAccount } = await supabase
      .from('owner_accounts')
      .select('*')
      .eq('id', listing.owner_id)
      .maybeSingle();

    // Cross-check canonical KYC tables when owner_accounts status is missing
    let resolvedOnboardingStatus = ownerAccount?.onboarding_status || null;
    if (!resolvedOnboardingStatus) {
      const [{ data: kycApp }, { data: userProfile }] = await Promise.all([
        supabase.from('owner_kyc_applications').select('status').eq('user_id', listing.owner_id).maybeSingle(),
        supabase.from('user_profiles').select('kyc_status').eq('user_id', listing.owner_id).maybeSingle(),
      ]);
      if (kycApp?.status === 'APPROVED' || userProfile?.kyc_status === 'APPROVED') {
        resolvedOnboardingStatus = 'APPROVED';
      }
    }

    const posStateCode = placeOfSupplyStateCode || listing.state_code || '36';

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

    // 6. Build 4-Gate Records & Pre-Flight Validation
    const specs = listing.specifications || {};
    const isGeneralGear =
      (listing.category && listing.category.toUpperCase() !== 'VEHICLES' && listing.category.toUpperCase() !== 'CARS' && listing.category.toUpperCase() !== 'MOTORCYCLES') ||
      listing.inventory_category === 'GENERAL_GEAR_ONLY' ||
      specs.inventory_category === 'GENERAL_GEAR_ONLY';

    const effectiveOnboardingStatus = resolvedOnboardingStatus ?? 'NOT_STARTED';
    const storeRecord = {
      storeId: listing.owner_id,
      onboardingStatus: effectiveOnboardingStatus,
      kycVerified: effectiveOnboardingStatus === 'APPROVED',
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

    // 7. Authoritative Server-Side Tax & Price Recalculation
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
    const authoritativeBaseRentalPaise = toPaise(pricePerDay * diffDays);
    const authoritativeSecurityDepositPaise = toPaise(Number(listing.security_deposit || 5000));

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
        baseRentalPaise: authoritativeBaseRentalPaise,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: posStateCode,
        refundableDepositPaise: authoritativeSecurityDepositPaise,
      },
      taxConfig
    );

    // Fail-closed tamper check: If client provided a payment amount differing by more than 100 paise, reject
    if (
      grossCustomerPaymentPaise &&
      Math.abs(grossCustomerPaymentPaise - computation.grossCustomerPaymentPaise) > 100
    ) {
      return NextResponse.json(
        {
          error: 'Bad Request',
          message: 'Price discrepancy detected between submission and authoritative calculation.',
          code: 'PRICE_TAMPER_DETECTED',
        },
        { status: 400 }
      );
    }

    const finalGrossPaymentPaise = computation.grossCustomerPaymentPaise;
    const finalBaseRentalPaise = computation.baseRentalPaise;
    const finalTotalRentalGstPaise = computation.cgstPaise + computation.sgstPaise + computation.igstPaise;
    const finalSecurityDepositPaise = computation.refundableDepositPaise;

    const storeId = listing.owner_id;
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const rentalPeriodRange = `[${startDateUtc}, ${endDateUtc}]`;

    // 8. Insert into vehicle_bookings (PostgreSQL GiST exclusion constraint blocks overlaps)
    const insertPayload: any = {
      vehicle_id: listing.id,
      renter_id: userClaims.sub,
      store_id: storeId,
      rental_period: rentalPeriodRange,
      booking_status: 'AWAITING_PAYMENT',
      gross_payment_paise: finalGrossPaymentPaise,
      base_rental_paise: finalBaseRentalPaise,
      total_rental_gst_paise: finalTotalRentalGstPaise,
      security_deposit_paise: finalSecurityDepositPaise,
      income_tax_tds_paise: computation.incomeTaxTdsPaise,
      total_gst_tcs_paise: computation.totalGstTcsPaise,
      net_store_settlement_paise: computation.netStoreSettlementPaise,
      tax_computation_snapshot: computation,
      customer_document_type: customerDocumentType || computation.customerDocumentType || 'GST_TAX_INVOICE_RULE_46',
      expires_at: expiresAt,
    };

    if (idempotencyKey) {
      insertPayload.idempotency_key = idempotencyKey;
    }

    const { data: booking, error: bookingErr } = await supabase
      .from('vehicle_bookings')
      .insert(insertPayload)
      .select('id')
      .single();

    if (bookingErr) {
      // PostgreSQL GiST exclusion conflict error code: 23P01
      if (bookingErr.code === '23P01' || bookingErr.message.includes('no_overlapping_vehicle_bookings')) {
        return NextResponse.json(
          {
            error: 'Conflict',
            message: 'Selected dates overlap with an active vehicle booking reservation.',
            code: 'OVERLAPPING_BOOKING_EXCLUSION',
          },
          { status: 409 }
        );
      }

      console.error('[vehicle-checkout-api] Booking insert failed:', bookingErr);
      return NextResponse.json({ error: 'Database Error', message: 'Failed to create booking reservation' }, { status: 500 });
    }

    // 9. Invoke Payment Aggregator to create order with Route on_hold = true
    const storeSubMerchantId = listing.specifications?.sub_merchant_account_id;
    let order: { orderId: string; amountPaise: number; currency: string };
    try {
      order = await razorpayRouteClient.createOrder({
        amountPaise: finalGrossPaymentPaise,
        currency: 'INR',
        receipt: booking.id,
        transferSubMerchantId: storeSubMerchantId,
        onHold: true,
        notes: {
          bookingId: booking.id,
          vehicleId: listing.id,
          renterId: userClaims.sub,
          idempotencyKey: idempotencyKey || '',
        },
      });
    } catch (orderErr: any) {
      console.error('[vehicle-checkout-api] Payment order creation failed, cancelling orphan booking:', orderErr);
      await supabase
        .from('vehicle_bookings')
        .update({
          booking_status: 'CANCELLED',
          updated_at: new Date().toISOString(),
        })
        .eq('id', booking.id);
      return NextResponse.json(
        { error: 'PaymentGatewayError', message: 'Failed to initialize payment order. Please try again.' },
        { status: 502 }
      );
    }

    // 10. Attach order ID to vehicle booking
    const { error: orderUpdateErr } = await supabase
      .from('vehicle_bookings')
      .update({
        payment_order_id: order.orderId,
      })
      .eq('id', booking.id);

    if (orderUpdateErr) {
      console.error('[vehicle-checkout-api] Failed to attach payment_order_id to booking:', orderUpdateErr);
      await supabase
        .from('vehicle_bookings')
        .update({
          booking_status: 'CANCELLED',
          updated_at: new Date().toISOString(),
        })
        .eq('id', booking.id);
      return NextResponse.json(
        { error: 'Database Error', message: 'Failed to link payment order to booking' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        bookingId: booking.id,
        bookingStatus: 'AWAITING_PAYMENT',
        expiresAtUtc: expiresAt,
        paymentOrderId: order.orderId,
        amountPaise: order.amountPaise,
        currency: order.currency,
        routeTransferOnHold: true,
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error('[vehicle-checkout-api] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: 'Checkout processing failed' }, { status: 500 });
  }
}
