// src/app/api/admin/compliance/export-audit-pack/route.ts
// Compliance Officer Audit Report Exporter with Strict PII Scrubbing & SHA-256 Checksum
// Restricted to role === 'ADMIN' | 'SUPER_ADMIN'

import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { resolveAuthenticatedAdmin } from '@/lib/compliance/server-auth';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const FORBIDDEN_PII_KEYS = new Set([
  'pan_number',
  'pan_ciphertext',
  'pan_hash',
  'account_number',
  'account_number_ciphertext',
]);

/**
 * Recursively scrubs any accidental raw PII or ciphertexts before export
 */
function scrubSensitiveData(obj: any): any {
  if (Array.isArray(obj)) {
    return obj.map(scrubSensitiveData);
  }
  if (obj !== null && typeof obj === 'object') {
    const cleaned: Record<string, any> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (!FORBIDDEN_PII_KEYS.has(key)) {
        cleaned[key] = scrubSensitiveData(value);
      }
    }
    return cleaned;
  }
  return obj;
}

export async function GET(req: NextRequest) {
  try {
    // 1. Enforce Admin Authentication Guard
    const { context: admin, errorResponse } = await resolveAuthenticatedAdmin(req);
    if (errorResponse) {
      return errorResponse;
    }
    if (!admin) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Admin authentication required' },
        { status: 401 }
      );
    }

    const role = (admin.role || '').toUpperCase();
    if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
      return NextResponse.json(
        { success: false, error: 'Forbidden: administrative privilege required' },
        { status: 403 }
      );
    }

    const adminClient = getSupabaseAdminClient();

    // 2. Fetch compliance store register
    const { data: stores, error: storesErr } = await adminClient
      .from('v_compliance_audit_store_register')
      .select('*')
      .order('created_at', { ascending: false });

    // Fallback if view not yet applied locally: query store_onboarding_profiles
    let rawStores = stores;
    if (storesErr || !rawStores) {
      const { data: sopFallback } = await adminClient
        .from('store_onboarding_profiles')
        .select('*')
        .order('created_at', { ascending: false });

      rawStores = (sopFallback || []).map((s: any) => ({
        store_id: s.store_id,
        owner_user_id: s.owner_user_id,
        store_slug: s.store_slug,
        store_display_name: s.store_display_name,
        legal_entity_name: s.legal_entity_name,
        entity_type: s.entity_type,
        tax_status: s.tax_status,
        gstin: s.gstin,
        pan_last4: s.pan_last4,
        pan_encrypted_at_rest: Boolean(s.pan_ciphertext && s.pan_ciphertext.startsWith('enc:v1:')),
        pan_plaintext_scrubbed: s.pan_number === null,
        state_code: s.state_code,
        city: s.city,
        pincode: s.pincode,
        inventory_category: s.inventory_category,
        operator_licence_number: s.operator_licence_number,
        operator_licence_expiry: s.operator_licence_expiry,
        bank_account_number_masked: s.bank_account_number_masked,
        bank_ifsc_code: s.bank_ifsc_code,
        penny_drop_verified: s.penny_drop_verified,
        onboarding_status: s.onboarding_status,
        vehicle_gate_status: s.vehicle_gate_status,
        listing_gate_status: s.listing_gate_status,
        payment_status: s.payment_status,
        reviewed_by: s.reviewed_by,
        reviewed_at: s.reviewed_at,
        created_at: s.created_at,
        updated_at: s.updated_at,
      }));
    }

    // 3. Fetch statutory DPDP consent logs
    const { data: consentLogs } = await adminClient
      .from('owner_consent_logs')
      .select(`
        id,
        owner_user_id,
        store_id,
        declaration_code,
        consent_version,
        d1_business_identity,
        d2_gst_unregistered,
        d3_gst_registered,
        d4_commercial_vehicle_compliance,
        d5_payment_and_tds_authorisation,
        d6_marketplace_intermediary_role,
        d7_refund_and_damage_rules,
        d8_dpdp_privacy_notice_unbundled,
        consent_sha256_hash,
        consented_at
      `)
      .order('consented_at', { ascending: false });

    // 3b. Fetch canonical owner_consents records
    const { data: ownerConsents } = await adminClient
      .from('owner_consents')
      .select('id, owner_id, consent_type, document_version, document_hash, agreed_at')
      .order('agreed_at', { ascending: false });

    // 4. Fetch KYC document access logs
    const { data: accessLogs } = await adminClient
      .from('kyc_document_access_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);

    // 5. Strict PII Scrubbing Invariant
    const scrubbedStores = scrubSensitiveData(rawStores || []);
    const scrubbedConsents = scrubSensitiveData(consentLogs || []);
    const scrubbedOwnerConsents = scrubSensitiveData(ownerConsents || []);
    const scrubbedAccessLogs = scrubSensitiveData(accessLogs || []);

    const payloadData = {
      stores: scrubbedStores,
      consentLogs: scrubbedConsents,
      ownerConsents: scrubbedOwnerConsents,
      kycAccessLogs: scrubbedAccessLogs,
    };

    // Serialize and verify zero raw PII or ciphertexts
    const serializedData = JSON.stringify(payloadData);
    for (const forbidden of FORBIDDEN_PII_KEYS) {
      if (serializedData.includes(`"${forbidden}"`)) {
        throw new Error(`[CRITICAL_SECURITY] Export serialization contained forbidden key: ${forbidden}`);
      }
    }

    // 6. Compute cryptographic SHA-256 checksum over the scrubbed data payload
    const exportSha256Checksum = crypto.createHash('sha256').update(serializedData).digest('hex');

    // 7. Audit log the compliance export event
    const clientIp =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip') ||
      'unknown';
    const userAgent = req.headers.get('user-agent') || 'unknown';

    try {
      const { error: logErr } = await adminClient.from('kyc_document_access_logs').insert({
        admin_user_id: admin.userId,
        store_id: null,
        object_path: `EXPORT_SHA256:${exportSha256Checksum.slice(0, 16)}`,
        signed_url_ttl_seconds: 60,
        ip_address: clientIp,
        user_agent: userAgent,
      });
      if (logErr) {
        console.warn('[export-audit-pack] Audit log insert warning:', logErr.message || logErr);
      }
    } catch (logErr) {
      console.warn('[export-audit-pack] Audit log insert non-fatal warning:', logErr);
    }

    return NextResponse.json({
      success: true,
      exportedAt: new Date().toISOString(),
      exportedByAdminId: admin.userId,
      exportSha256Checksum,
      summary: {
        totalStores: scrubbedStores.length,
        totalConsents: scrubbedConsents.length,
        totalAccessLogs: scrubbedAccessLogs.length,
      },
      data: payloadData,
    });
  } catch (err: any) {
    console.error('[export-audit-pack] Unexpected error during export:', err);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
