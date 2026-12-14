import { getSupabaseAdminClient } from '@/lib/supabase';
import { decryptSensitiveField } from '@/lib/compliance/crypto';

export interface KycPayoutSetupResult {
  success: boolean;
  status: number;
  error?: string;
  contact_id?: string;
  fund_account_id?: string;
}

/**
 * Provisions RazorpayX contact and fund account for an owner during KYC approval
 * and persists the verified payout identifiers across user_profiles and payout tables.
 */
export async function setupOwnerKycPayoutAccount(userId: string): Promise<KycPayoutSetupResult> {
  try {
    if (!userId || typeof userId !== 'string' || !userId.trim()) {
      return { success: false, status: 400, error: 'Missing userId parameter' };
    }

    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Fetch owner profile
    const { data: userProfile, error: profileErr } = await supabaseAdmin
      .from('user_profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (profileErr || !userProfile) {
      console.error(`[kycPayoutSetup] Failed to fetch profile for user ${userId}:`, profileErr);
      return { success: false, status: 404, error: 'Owner profile not found' };
    }

    const { data: userData, error: userErr } = await supabaseAdmin
      .from('users')
      .select('full_name, email')
      .eq('id', userId)
      .maybeSingle();

    if (userErr || !userData) {
      console.error(`[kycPayoutSetup] Failed to fetch user data for user ${userId}:`, userErr);
      return { success: false, status: 404, error: 'Owner user credentials not found' };
    }

    // 2. Fetch payout method: check modern payout_methods (UPI) first, fallback to legacy owner_payout_accounts
    const { data: upiPayout } = await supabaseAdmin
      .from('payout_methods')
      .select('*')
      .eq('user_id', userId)
      .eq('is_primary', true)
      .maybeSingle();

    let legacyPayoutAccount: any = null;
    if (!upiPayout) {
      const { data: payoutAccount, error: payoutErr } = await supabaseAdmin
        .from('owner_payout_accounts')
        .select('*')
        .eq('owner_id', userId)
        .maybeSingle();

      if (payoutErr || !payoutAccount) {
        console.error(`[kycPayoutSetup] No payout method (UPI or bank) found for owner ${userId}`);
        return { success: false, status: 404, error: 'Owner payout method not found' };
      }
      legacyPayoutAccount = payoutAccount;
    }

    const razorpayKeyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID;
    const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET;

    if (!razorpayKeyId || !razorpayKeySecret) {
      console.error('[CRITICAL_ALERT] kycPayoutSetup failed: missing Razorpay credentials env vars.');
      return { success: false, status: 500, error: 'Missing Razorpay credentials' };
    }

    const isTestMode = razorpayKeyId.startsWith('rzp_test_');
    let contactId: string | undefined = userProfile.razorpayx_contact_id || undefined;
    let fundAccountId: string | undefined = undefined;

    if (isTestMode) {
      console.warn(`[kycPayoutSetup] TEST MODE: Skipping real RazorpayX call. Mocking contact/fund IDs for ${userId}.`);
      if (!contactId) {
        contactId = 'mock_cont_' + userId.slice(0, 8);
      }
      fundAccountId = 'mock_fa_' + userId.slice(0, 8);
    } else {
      const authHeader = 'Basic ' + Buffer.from(`${razorpayKeyId}:${razorpayKeySecret}`).toString('base64');

      // 3. Create RazorpayX Contact if not exists
      if (!contactId) {
        const contactResponse = await fetch('https://api.razorpay.com/v1/contacts', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': authHeader,
          },
          body: JSON.stringify({
            name: userData.full_name,
            email: userData.email,
            type: 'vendor',
            reference_id: userId,
          }),
        });

        if (!contactResponse.ok) {
          const errData = await contactResponse.text();
          console.error(`[CRITICAL_ALERT] kycPayoutSetup failed: RazorpayX contact creation failed for ${userId}. Error:`, errData);
          return { success: false, status: 502, error: 'RazorpayX contact creation failed' };
        }

        const contactData = await contactResponse.json().catch(() => ({}));
        contactId = contactData?.id;
        if (!contactId) {
          console.error(`[CRITICAL_ALERT] kycPayoutSetup failed: RazorpayX contact response missing id for ${userId}.`);
          return { success: false, status: 502, error: 'RazorpayX contact creation failed' };
        }
      }

      // 4. Create RazorpayX Fund Account (VPA / UPI or Bank Account)
      let bankAccountNumber: string | undefined;
      if (!upiPayout && legacyPayoutAccount) {
        if (legacyPayoutAccount.account_number) {
          bankAccountNumber = legacyPayoutAccount.account_number;
        } else if (legacyPayoutAccount.account_number_ciphertext) {
          try {
            bankAccountNumber = decryptSensitiveField(legacyPayoutAccount.account_number_ciphertext);
          } catch (decryptErr) {
            console.error(`[CRITICAL_ALERT] kycPayoutSetup failed to decrypt bank account for ${userId}:`, decryptErr);
            return { success: false, status: 500, error: 'Failed to decrypt owner bank account details' };
          }
        }

        if (!bankAccountNumber || !legacyPayoutAccount.ifsc) {
          return { success: false, status: 400, error: 'Owner bank account details incomplete' };
        }
      }

      const fundAccountPayload = upiPayout
        ? {
            contact_id: contactId,
            account_type: 'vpa',
            vpa: {
              address: upiPayout.upi_id,
            },
          }
        : {
            contact_id: contactId,
            account_type: 'bank_account',
            bank_account: {
              name: userData.full_name,
              ifsc: legacyPayoutAccount.ifsc,
              account_number: bankAccountNumber,
            },
          };

      const fundResponse = await fetch('https://api.razorpay.com/v1/fund_accounts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': authHeader,
        },
        body: JSON.stringify(fundAccountPayload),
      });

      if (!fundResponse.ok) {
        const errData = await fundResponse.text();
        console.error(`[CRITICAL_ALERT] kycPayoutSetup failed: RazorpayX fund account creation failed for ${userId}. Error:`, errData);
        return { success: false, status: 502, error: 'RazorpayX fund account creation failed' };
      }

      const fundData = await fundResponse.json().catch(() => ({}));
      fundAccountId = fundData?.id;
      if (!fundAccountId) {
        console.error(`[CRITICAL_ALERT] kycPayoutSetup failed: RazorpayX fund account response missing id for ${userId}.`);
        return { success: false, status: 502, error: 'RazorpayX fund account creation failed' };
      }
    }

    // 5. Persist payout references to database
    const nowIso = new Date().toISOString();
    const { error: updateProfileErr } = await supabaseAdmin
      .from('user_profiles')
      .update({
        razorpayx_contact_id: contactId,
        razorpayx_fund_account_id: fundAccountId,
        updated_at: nowIso,
      })
      .eq('user_id', userId);

    if (updateProfileErr) {
      console.error(`[CRITICAL_ALERT] kycPayoutSetup DB write failed for user_profiles update for ${userId}:`, updateProfileErr);
      return { success: false, status: 500, error: 'DB write failure on user_profiles update' };
    }

    if (upiPayout) {
      const { error: updateUpiErr } = await supabaseAdmin
        .from('payout_methods')
        .update({
          razorpay_fund_account_id: fundAccountId,
          verified_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', upiPayout.id);

      if (updateUpiErr) {
        console.warn(`[kycPayoutSetup] payout_methods update note for ${userId}:`, updateUpiErr);
      }
    } else if (legacyPayoutAccount) {
      const { error: updatePayoutErr } = await supabaseAdmin
        .from('owner_payout_accounts')
        .update({
          fund_account_id: fundAccountId,
          status: 'VERIFIED',
          verified_at: nowIso,
          updated_at: nowIso,
        })
        .eq('owner_id', userId);

      if (updatePayoutErr) {
        console.error(`[CRITICAL_ALERT] kycPayoutSetup DB write failed for owner_payout_accounts update for ${userId}:`, updatePayoutErr);
        return { success: false, status: 500, error: 'DB write failure on owner_payout_accounts update' };
      }
    }

    const { error: onboardingSyncErr } = await supabaseAdmin
      .from('store_onboarding_profiles')
      .update({
        payment_status: 'PAYMENT_ENABLED',
        updated_at: nowIso,
      })
      .eq('owner_user_id', userId);

    if (onboardingSyncErr) {
      console.warn(`[kycPayoutSetup] Failed to sync store_onboarding_profiles payment_status for ${userId}:`, onboardingSyncErr.message);
    }

    return {
      success: true,
      status: 200,
      contact_id: contactId,
      fund_account_id: fundAccountId,
    };
  } catch (err: any) {
    console.error('[CRITICAL_ALERT] kycPayoutSetup unexpected error:', err);
    return { success: false, status: 500, error: 'Unexpected error during payout account setup' };
  }
}
