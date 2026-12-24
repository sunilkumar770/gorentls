// src/app/api/owner/kyc/submit/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getCurrentUser } from '@/lib/auth';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { validateFullKycSubmission } from '@/lib/kyc/validation';
import { DECLARATIONS, GST_DECL_VERSION, hashDeclarationText } from '@/lib/kyc/declarations';
import type { KycSubmissionPayload } from '@/lib/kyc/types';
import { dispatchKycEventNotification } from '@/lib/kyc/notifications';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * POST /api/owner/kyc/submit
 * Atomic KYC submission endpoint for all 3 steps.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized: login required.' }, { status: 401 });
    }

    const body: KycSubmissionPayload = await req.json();

    // 1. Validate complete submission
    const validation = validateFullKycSubmission(body);
    if (!validation.valid) {
      return NextResponse.json({ success: false, error: validation.error }, { status: 400 });
    }

    const { store, gst, payout, finalConsentAccepted } = body;
    const admin = getSupabaseAdminClient();
    const nowIso = new Date().toISOString();

    // Guard: Prevent demoting already approved owner KYC applications (fail closed on read error)
    const { data: existingApp, error: existingAppError } = await admin
      .from('owner_kyc_applications')
      .select('id, status')
      .eq('user_id', user.id)
      .maybeSingle();

    if (existingAppError) {
      console.error('[submitKYC] Failed to check existing KYC application:', existingAppError);
      return NextResponse.json(
        { success: false, error: 'Failed to verify current KYC application status.' },
        { status: 500 }
      );
    }

    if (existingApp?.status === 'APPROVED') {
      return NextResponse.json(
        { success: false, error: 'Your KYC application has already been approved.' },
        { status: 400 }
      );
    }

    const clientIp =
      req.headers.get('cf-connecting-ip') ||
      req.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
      '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || 'Unknown';

    // 2. Prepare Declarations to record in append-only table
    const declarationsToRecord = [];

    // GST Declaration (U1, R1, or R2)
    let gstDeclKey: 'U1' | 'R1' | 'R2';
    if (gst.gstStatus === 'unregistered') {
      gstDeclKey = 'U1';
    } else if (gst.taxCollection === 'collecting') {
      gstDeclKey = 'R1';
    } else {
      gstDeclKey = 'R2';
    }

    const gstDeclDef = DECLARATIONS[gstDeclKey];
    declarationsToRecord.push({
      user_id: user.id,
      declaration_key: gstDeclKey,
      version: GST_DECL_VERSION,
      text_hash: hashDeclarationText(gstDeclDef.text),
      exact_text: gstDeclDef.text,
      accepted: gst.declarationAccepted,
      signed_name: gst.signedName.trim(),
      ip: clientIp,
      user_agent: userAgent,
      created_at: nowIso,
    });

    // Payout Declaration P1
    const p1Def = DECLARATIONS.P1;
    declarationsToRecord.push({
      user_id: user.id,
      declaration_key: 'P1',
      version: GST_DECL_VERSION,
      text_hash: hashDeclarationText(p1Def.text),
      exact_text: p1Def.text,
      accepted: payout.declarationAccepted,
      signed_name: gst.signedName.trim(), // Authorized with legal signed name
      ip: clientIp,
      user_agent: userAgent,
      created_at: nowIso,
    });

    // Final Consent Declaration
    if (finalConsentAccepted) {
      const finalDef = DECLARATIONS.FINAL_CONSENT;
      declarationsToRecord.push({
        user_id: user.id,
        declaration_key: 'FINAL_CONSENT',
        version: GST_DECL_VERSION,
        text_hash: hashDeclarationText(finalDef.text),
        exact_text: finalDef.text,
        accepted: true,
        signed_name: gst.signedName.trim(),
        ip: clientIp,
        user_agent: userAgent,
        created_at: nowIso,
      });
    }

    // Insert append-only declarations
    const { error: declError } = await admin.from('kyc_declarations').insert(declarationsToRecord);
    if (declError) {
      console.error('[submitKYC] Failed to record kyc_declarations:', declError);
      return NextResponse.json({ success: false, error: 'Failed to record signed statutory declarations.' }, { status: 500 });
    }

    // 3. Upsert owner_tax_profiles
    // Rule: if gst_status = unregistered, gstin must be null and tax_collection = none
    const isRegistered = gst.gstStatus === 'registered';
    const taxProfileData = {
      user_id: user.id,
      gst_status: gst.gstStatus,
      gstin: isRegistered ? (gst.gstin?.trim().toUpperCase() || null) : null,
      tax_collection: isRegistered ? gst.taxCollection : 'none',
      non_collection_reason: isRegistered && gst.taxCollection === 'not_collecting' ? gst.nonCollectionReason : null,
      non_collection_note: isRegistered && gst.taxCollection === 'not_collecting' ? (gst.nonCollectionNote?.trim() || null) : null,
      updated_at: nowIso,
    };

    const { error: taxError } = await admin
      .from('owner_tax_profile')
      .upsert(taxProfileData, { onConflict: 'user_id' });

    if (taxError) {
      console.error('[submitKYC] Failed to upsert owner_tax_profiles:', taxError);
      return NextResponse.json({ success: false, error: 'Failed to record tax profile.' }, { status: 500 });
    }

    // 4. Upsert payout_methods (UPI First)
    const { error: payoutError } = await admin
      .from('payout_methods')
      .upsert(
        {
          user_id: user.id,
          type: 'upi',
          upi_id: payout.primaryUpiId.trim().toLowerCase(),
          is_primary: true,
          holder_name: payout.holderName?.trim() || gst.signedName.trim(),
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      );

    if (payoutError) {
      console.error('[submitKYC] Failed to upsert payout_methods:', payoutError);
      return NextResponse.json({ success: false, error: 'Failed to record payout method.' }, { status: 500 });
    }

    // 5. Update/Upsert owner_kyc_applications
    const { data: kycApplication, error: kycError } = await admin
      .from('owner_kyc_applications')
      .upsert(
        {
          user_id: user.id,
          store_name: store.storeName.trim(),
          store_phone: store.storePhone.trim(),
          store_email: store.storeEmail.trim(),
          store_type: store.storeType || 'OTHER',
          store_address_line1: store.storeAddressLine1?.trim() || store.formattedAddress?.trim() || '',
          store_address_line2: store.storeAddressLine2?.trim() || null,
          store_city: store.storeCity?.trim() || '',
          store_state: store.storeState?.trim() || '',
          store_pincode: store.storePincode?.trim() || '',
          formatted_address: store.formattedAddress || null,
          place_id: store.placeId || null,
          latitude: store.latitude || null,
          longitude: store.longitude || null,
          locality: store.locality || null,
          landmark: store.landmark || null,
          map_url: store.mapUrl || null,
          address_source: store.addressSource || 'manual',
          is_address_verified: store.isAddressVerified ?? false,
          products_description: store.productsDescription.trim(),
          products_quantity_summary: store.productsQuantitySummary.trim(),
          aadhaar_front_url: store.aadhaarFrontUrl || null,
          status: 'SUBMITTED',
          submitted_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      )
      .select()
      .single();

    if (kycError) {
      console.error('[submitKYC] owner_kyc_applications upsert error:', kycError);
      return NextResponse.json({ success: false, error: 'Failed to record store KYC application.' }, { status: 500 });
    }

    // 6. Update user_profiles kyc_status
    const { error: profileError } = await admin
      .from('user_profiles')
      .update({
        kyc_status: 'SUBMITTED',
        gst_number: isRegistered ? (gst.gstin?.trim().toUpperCase() || null) : null,
        updated_at: nowIso,
      })
      .eq('user_id', user.id);

    if (profileError) {
      console.error('[submitKYC] Failed to update user_profiles kyc_status:', profileError);
      return NextResponse.json({ success: false, error: 'Failed to synchronize owner profile status.' }, { status: 500 });
    }

    // 7. Clear or advance kyc_drafts
    const { error: draftError } = await admin
      .from('kyc_drafts')
      .update({ current_step: 3, updated_at: nowIso })
      .eq('user_id', user.id);

    if (draftError) {
      console.error('[submitKYC] Failed to update kyc_drafts:', draftError);
      return NextResponse.json({ success: false, error: 'Failed to update KYC draft progress.' }, { status: 500 });
    }

    // 8. Dispatch notification & email to owner
    const notificationResult = await dispatchKycEventNotification({
      userId: user.id,
      event: 'SUBMITTED',
      storeName: store.storeName.trim(),
      ownerEmail: user.email || store.storeEmail.trim(),
    });

    const retryableChannels: Array<'inApp' | 'email'> = [];
    if (!notificationResult.channels.inApp.ok && notificationResult.channels.inApp.retryable) {
      retryableChannels.push('inApp');
    }
    if (!notificationResult.channels.email.ok && notificationResult.channels.email.retryable) {
      retryableChannels.push('email');
    }

    if (!notificationResult.success) {
      console.warn('[submitKYC] Notification dispatch incomplete:', {
        kycApplicationId: kycApplication?.id,
        retryableChannels,
      });
    }

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/kyc');
    revalidatePath('/owner');

    return NextResponse.json({
      success: true,
      message: 'KYC application submitted successfully.',
      kycApplicationId: kycApplication?.id,
      status: 'SUBMITTED',
      notification: {
        success: notificationResult.success,
        notificationId: notificationResult.notificationId,
        channels: notificationResult.channels,
        retryableChannels,
      },
    });
  } catch (err: unknown) {
    console.error('[POST /api/owner/kyc/submit] Unexpected error:', err);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
