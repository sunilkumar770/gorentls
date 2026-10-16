// src/app/api/admin/kyc-approve/route.ts
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { getSupabaseAdminClient } from '@/lib/supabase';

export async function POST(req: Request) {
  try {
    // 1. Verify admin role
    const adminProfile = await getCurrentUser();
    if (!adminProfile || (adminProfile.role !== 'ADMIN' && adminProfile.role !== 'SUPER_ADMIN')) {
      return new NextResponse(JSON.stringify({ error: 'Forbidden' }), { status: 403 });
    }

    const { userId } = await req.json();
    if (!userId) {
      return new NextResponse(JSON.stringify({ error: 'Missing userId parameter' }), { status: 400 });
    }

    const supabaseAdmin = getSupabaseAdminClient();

    // 2. Fetch owner data
    const { data: userProfile, error: profileErr } = await supabaseAdmin
      .from('user_profiles')
      .select('*')
      .eq('user_id', userId)
      .single();

    if (profileErr || !userProfile) {
      console.error(`[kyc-approve] Failed to fetch profile for user ${userId}:`, profileErr);
      return new NextResponse(JSON.stringify({ error: 'Owner profile not found' }), { status: 404 });
    }

    const { data: userData, error: userErr } = await supabaseAdmin
      .from('users')
      .select('full_name, email')
      .eq('id', userId)
      .single();

    if (userErr || !userData) {
      console.error(`[kyc-approve] Failed to fetch user data for user ${userId}:`, userErr);
      return new NextResponse(JSON.stringify({ error: 'Owner user credentials not found' }), { status: 404 });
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
        console.error(`[kyc-approve] No payout method (UPI or bank) found for owner ${userId}`);
        return new NextResponse(JSON.stringify({ error: 'Owner payout method not found' }), { status: 404 });
      }
      legacyPayoutAccount = payoutAccount;
    }

    const razorpayKeyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
    const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET;

    if (!razorpayKeyId || !razorpayKeySecret) {
      console.error('[CRITICAL_ALERT] kyc-approve failed: missing Razorpay credentials env vars.');
      return new NextResponse(JSON.stringify({ error: 'Missing Razorpay credentials' }), { status: 500 });
    }

    const isTestMode = razorpayKeyId.startsWith('rzp_test_');
    let contactId = userProfile.razorpayx_contact_id;
    let fundAccountId = null;

    if (isTestMode) {
      console.warn(`[kyc-approve] TEST MODE: Skipping real RazorpayX call. Mocking contact/fund IDs for ${userId}.`);
      if (!contactId) {
        contactId = 'mock_cont_' + userId.slice(0, 8);
      }
      fundAccountId = 'mock_fa_' + userId.slice(0, 8);
    } else {
      // 3. Create RazorpayX Contact if not exists
      if (!contactId) {
        const contactResponse = await fetch('https://api.razorpay.com/v1/contacts', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Basic ' + Buffer.from(`${razorpayKeyId}:${razorpayKeySecret}`).toString('base64')
          },
          body: JSON.stringify({
            name: userData.full_name,
            email: userData.email,
            type: 'vendor',
            reference_id: userId
          })
        });

        if (!contactResponse.ok) {
          const errData = await contactResponse.text();
          console.error(`[CRITICAL_ALERT] kyc-approve failed: RazorpayX contact creation failed for ${userId}. Error:`, errData);
          return new NextResponse(JSON.stringify({ error: 'RazorpayX contact creation failed', details: errData }), { status: 502 });
        }

        const contactData = await contactResponse.json();
        contactId = contactData.id;
      }

      // 4. Create RazorpayX Fund Account (VPA / UPI or Bank Account)
      const fundAccountPayload = upiPayout
        ? {
            contact_id: contactId,
            account_type: 'vpa',
            vpa: {
              address: upiPayout.upi_id
            }
          }
        : {
            contact_id: contactId,
            account_type: 'bank_account',
            bank_account: {
              name: userData.full_name,
              ifsc: legacyPayoutAccount.ifsc,
              account_number: legacyPayoutAccount.account_number
            }
          };

      const fundResponse = await fetch('https://api.razorpay.com/v1/fund_accounts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Basic ' + Buffer.from(`${razorpayKeyId}:${razorpayKeySecret}`).toString('base64')
        },
        body: JSON.stringify(fundAccountPayload)
      });

      if (!fundResponse.ok) {
        const errData = await fundResponse.text();
        console.error(`[CRITICAL_ALERT] kyc-approve failed: RazorpayX fund account creation failed for ${userId}. Error:`, errData);
        return new NextResponse(JSON.stringify({ error: 'RazorpayX fund account creation failed', details: errData }), { status: 502 });
      }

      const fundData = await fundResponse.json();
      fundAccountId = fundData.id;
    }

    // 5. Update database records in transaction-like sequence
    const { error: updateProfileErr } = await supabaseAdmin
      .from('user_profiles')
      .update({
        razorpayx_contact_id: contactId,
        razorpayx_fund_account_id: fundAccountId,
        updated_at: new Date().toISOString()
      })
      .eq('user_id', userId);

    if (updateProfileErr) {
      console.error(`[CRITICAL_ALERT] kyc-approve DB write failed for user_profiles update for ${userId}:`, updateProfileErr);
      return new NextResponse(JSON.stringify({ error: 'DB write failure on user_profiles update' }), { status: 500 });
    }

    if (upiPayout) {
      const { error: updateUpiErr } = await supabaseAdmin
        .from('payout_methods')
        .update({
          razorpay_fund_account_id: fundAccountId,
          verified_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq('id', upiPayout.id);

      if (updateUpiErr) {
        console.warn(`[kyc-approve] payout_methods update note for ${userId}:`, updateUpiErr);
      }
    } else if (legacyPayoutAccount) {
      const { error: updatePayoutErr } = await supabaseAdmin
        .from('owner_payout_accounts')
        .update({
          fund_account_id: fundAccountId,
          status: 'VERIFIED',
          verified_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq('owner_id', userId);

      if (updatePayoutErr) {
        console.error(`[CRITICAL_ALERT] kyc-approve DB write failed for owner_payout_accounts update for ${userId}:`, updatePayoutErr);
        return new NextResponse(JSON.stringify({ error: 'DB write failure on owner_payout_accounts update' }), { status: 500 });
      }
    }

    return NextResponse.json({ success: true, contact_id: contactId, fund_account_id: fundAccountId });
  } catch (err: any) {
    console.error('[CRITICAL_ALERT] kyc-approve unexpected error:', err);
    return new NextResponse(JSON.stringify({ error: err.message || 'Unexpected error' }), { status: 500 });
  }
}
