// src/app/api/owner/onboarding/verify-bank/route.ts
// Server-Verified Bank Account Route
// Validates: VerifyBankPayloadSchema (account number confirmation, IFSC)
// Enforces: AES-256-GCM encryption of account number via crypto.ts (zero plaintext)
// Records snapshot in owner_verification_results and creates unverified/verified owner_bank_accounts entry.

import { NextRequest, NextResponse } from 'next/server';
import { resolveAuthenticatedOwner, enforceOnboardingRateLimit } from '@/lib/compliance/server-auth';
import { VerifyBankPayloadSchema } from '@/lib/compliance/schemas';
import { getBankVerificationProvider } from '@/lib/compliance/providers/bank';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(req: NextRequest) {
  // 1. Authenticate owner strictly from session
  const { context, errorResponse } = await resolveAuthenticatedOwner(req);
  if (errorResponse) return errorResponse;
  if (!context) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  // Enforce route-specific rate limit on Bank verification
  const bankRateLimit = await enforceOnboardingRateLimit(req, context.userId);
  if (bankRateLimit) return bankRateLimit;

  // 2. Parse and validate payload
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = VerifyBankPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Validation failed', details: parsed.error.issues },
      { status: 400 }
    );
  }

  const { accountNumber, ifsc, accountHolderName, bankName } = parsed.data;
  const adminClient = getSupabaseAdminClient();

  try {
    // 3. Execute provider verification (which handles encryption of account number internally)
    const provider = getBankVerificationProvider();
    let providerResult;

    try {
      providerResult = await provider.verifyBankAccount({
        accountNumber,
        ifsc,
        accountHolderName,
        bankName,
      });
    } catch (providerErr: any) {
      console.warn('[verify-bank] Provider call exception, defaulting to PENNY_DROP_PENDING:', providerErr);
      const { encryptSensitiveField } = await import('@/lib/compliance/crypto');
      const fallbackEncrypted = encryptSensitiveField(accountNumber);
      providerResult = {
        provider: 'PROVIDER_ERROR_FALLBACK',
        referenceId: `fallback_bank_${Date.now()}`,
        status: 'ERROR' as const,
        verificationStatus: 'PENNY_DROP_PENDING' as const,
        encryptedAccount: fallbackEncrypted,
        errorMessage: providerErr?.message || 'External bank provider unavailable',
        rawResponse: { error: String(providerErr) },
      };
    }

    const { encryptedAccount } = providerResult;

    // 4. Record snapshot in owner_verification_results (Append-Only)
    try {
      await adminClient.from('owner_verification_results').insert({
        owner_id: context.ownerId,
        verification_type: 'BANK_ACCOUNT',
        provider: providerResult.provider,
        reference_id: providerResult.referenceId,
        status: providerResult.status,
        provider_snapshot: providerResult.rawResponse || {},
        verified_at: new Date().toISOString(),
      });
    } catch (dbErr) {
      console.error('[verify-bank] Failed to append owner_verification_results:', dbErr);
    }

    // 5. Store / update encrypted bank account record in owner_bank_accounts
    try {
      if (providerResult.verificationStatus === 'VERIFIED') {
        // Reset any existing default bank accounts to avoid uq_owner_bank_default_verified partial index violation
        await adminClient
          .from('owner_bank_accounts')
          .update({ is_default: false })
          .eq('owner_id', context.ownerId)
          .eq('is_default', true);
      }

      // Check if account already exists by hash for this owner
      const { data: existingAccount } = await adminClient
        .from('owner_bank_accounts')
        .select('id')
        .eq('owner_id', context.ownerId)
        .eq('account_number_hash', encryptedAccount.hash)
        .maybeSingle();

      if (existingAccount) {
        await adminClient
          .from('owner_bank_accounts')
          .update({
            account_number_ciphertext: encryptedAccount.ciphertext,
            account_number_last4: encryptedAccount.last4,
            ifsc_code: ifsc,
            bank_name: bankName || 'Bank',
            account_holder_name: accountHolderName,
            verification_status: providerResult.verificationStatus,
            is_default: providerResult.verificationStatus === 'VERIFIED',
            verified_at: providerResult.verificationStatus === 'VERIFIED' ? new Date().toISOString() : null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', existingAccount.id);
      } else {
        await adminClient.from('owner_bank_accounts').insert({
          owner_id: context.ownerId,
          account_number_ciphertext: encryptedAccount.ciphertext,
          account_number_hash: encryptedAccount.hash,
          account_number_last4: encryptedAccount.last4,
          ifsc_code: ifsc,
          bank_name: bankName || 'Bank',
          account_holder_name: accountHolderName,
          verification_status: providerResult.verificationStatus,
          is_default: providerResult.verificationStatus === 'VERIFIED',
          verified_at: providerResult.verificationStatus === 'VERIFIED' ? new Date().toISOString() : null,
        });
      }
    } catch (bankDbErr) {
      console.warn('[verify-bank] Could not update/insert owner_bank_accounts:', bankDbErr);
    }

    // 6. Return sanitized non-sensitive result to client
    return NextResponse.json({
      success: true,
      verificationStatus: providerResult.verificationStatus,
      accountHolderName,
      bankName: bankName || 'Bank',
      ifsc,
      accountNumberLast4: encryptedAccount.last4,
      referenceId: providerResult.referenceId,
      requiresManualReview: providerResult.verificationStatus !== 'VERIFIED',
    });
  } catch (err: any) {
    console.error('[verify-bank] Unexpected error:', err);
    return NextResponse.json({
      success: false,
      error: 'Bank verification service encountered an unexpected error',
    }, { status: 500 });
  }
}
