import { NextRequest, NextResponse } from 'next/server';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import { createClient } from '@supabase/supabase-js';
import { getRazorpayKeys } from '@/lib/razorpay';

export function validateBankAccountInput(
  bankAccountNumber: unknown,
  ifscCode: unknown,
  accountHolderName: unknown
): { valid: boolean; error?: string; cleanAccount?: string; cleanIfsc?: string; cleanName?: string } {
  if (!bankAccountNumber || !ifscCode || !accountHolderName) {
    return { valid: false, error: 'Missing bank account number, IFSC code, or account holder name' };
  }

  const cleanAccount = String(bankAccountNumber).trim();
  const cleanIfsc = String(ifscCode).trim().toUpperCase();
  const cleanName = String(accountHolderName).trim();

  if (!/^\d{9,18}$/.test(cleanAccount)) {
    return { valid: false, error: 'Invalid bank account number. Must be between 9 and 18 numeric digits.' };
  }

  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
    return { valid: false, error: 'Invalid IFSC code format. Expected 11 alphanumeric characters (e.g., HDFC0001234).' };
  }

  if (cleanName.length < 2 || cleanName.length > 120) {
    return { valid: false, error: 'Invalid account holder name length.' };
  }

  return { valid: true, cleanAccount, cleanIfsc, cleanName };
}

export async function POST(req: NextRequest) {
  try {
    // 1. Auth check
    const authHeader = req.headers.get('Authorization');
    const token = authHeader?.startsWith('Bearer ')
      ? authHeader.substring(7)
      : req.cookies.get('gorentals_token')?.value || req.cookies.get('token')?.value;

    if (!token) return NextResponse.json({ error: 'Unauthorized: missing token' }, { status: 401 });

    const payload = await verifyAndParseToken(token);
    if (!payload || isTokenExpired(payload)) {
      return NextResponse.json({ error: 'Unauthorized: invalid token' }, { status: 401 });
    }

    const userId = payload.sub;

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    // 2. Verify KYC is APPROVED before allowing fund account creation
    const { data: kycApp } = await supabase
      .from('owner_kyc_applications')
      .select('status')
      .eq('user_id', userId)
      .maybeSingle();

    const { data: userProfile } = await supabase
      .from('user_profiles')
      .select('kyc_status, razorpayx_contact_id')
      .eq('user_id', userId)
      .maybeSingle();

    const isApproved = kycApp?.status === 'APPROVED' || userProfile?.kyc_status === 'APPROVED';

    if (!isApproved) {
      return NextResponse.json(
        { error: 'KYC must be approved before adding bank account' },
        { status: 403 }
      );
    }

    const { bank_account_number, ifsc_code, account_holder_name } = await req.json();

    const validation = validateBankAccountInput(bank_account_number, ifsc_code, account_holder_name);
    if (!validation.valid) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const cleanAccount = validation.cleanAccount!;
    const cleanIfsc = validation.cleanIfsc!;
    const cleanName = validation.cleanName!;

    const { keyId, keySecret } = getRazorpayKeys();
    const isTestMode = keyId.startsWith('rzp_test_');

    let contactId = userProfile?.razorpayx_contact_id;
    let fundAccountId = '';

    if (isTestMode) {
      if (!contactId) contactId = 'mock_cont_' + userId.slice(0, 8);
      fundAccountId = 'mock_fa_' + userId.slice(0, 8);
    } else {
      // 3. Create RazorpayX contact if not existing
      if (!contactId) {
        const { data: userData } = await supabase
          .from('users')
          .select('full_name, email')
          .eq('id', userId)
          .single();

        const contactRes = await fetch('https://api.razorpay.com/v1/contacts', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
          },
          body: JSON.stringify({
            name: cleanName || userData?.full_name || 'Vendor',
            email: userData?.email || undefined,
            type: 'vendor',
            reference_id: userId,
          }),
        });

        const contact = await contactRes.json();
        if (!contact.id) {
          console.error('[setup-fund-account] RazorpayX contact creation failed:', contact);
          return NextResponse.json({ error: 'Failed to create RazorpayX contact' }, { status: 502 });
        }
        contactId = contact.id;
      }

      // 4. Create fund account linked to contact
      const fundRes = await fetch('https://api.razorpay.com/v1/fund_accounts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
        },
        body: JSON.stringify({
          contact_id: contactId,
          account_type: 'bank_account',
          bank_account: {
            name: cleanName,
            ifsc: cleanIfsc,
            account_number: cleanAccount,
          },
        }),
      });
      const fundAccount = await fundRes.json();
      if (!fundAccount.id) {
        console.error('[setup-fund-account] RazorpayX fund account creation failed:', fundAccount);
        return NextResponse.json({ error: 'Failed to create fund account' }, { status: 502 });
      }
      fundAccountId = fundAccount.id;
    }

    // 5. Update user_profiles
    await supabase
      .from('user_profiles')
      .update({
        razorpayx_contact_id: contactId,
        razorpayx_fund_account_id: fundAccountId,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId);

    // 6. Upsert into owner_payout_accounts
    const { error: payoutErr } = await supabase
      .from('owner_payout_accounts')
      .upsert({
        owner_id: userId,
        fund_account_id: fundAccountId,
        account_number: cleanAccount,
        ifsc: cleanIfsc,
        status: 'VERIFIED',
        verified_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'owner_id' });

    if (payoutErr) {
      console.error('[setup-fund-account] Failed to upsert owner_payout_accounts:', payoutErr);
      return NextResponse.json({ error: 'Failed to save payout account' }, { status: 500 });
    }

    return NextResponse.json({ success: true, fund_account_id: fundAccountId, contact_id: contactId });
  } catch (err: any) {
    console.error('[setup-fund-account] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message || 'Unexpected failure' }, { status: 500 });
  }
}
