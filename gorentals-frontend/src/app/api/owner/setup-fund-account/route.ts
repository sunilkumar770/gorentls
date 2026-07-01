import { NextRequest, NextResponse } from 'next/server';
import { verifyAndParseToken } from '@/utils/jwt';
import { createClient } from '@supabase/supabase-js';

export async function POST(req: NextRequest) {
  try {
    // 1. Auth check
    const token = req.headers.get('Authorization')?.split(' ')[1];
    if (!token) return NextResponse.json({ error: 'Unauthorized: missing token' }, { status: 401 });

    const payload = await verifyAndParseToken(token);
    if (!payload) return NextResponse.json({ error: 'Unauthorized: invalid token' }, { status: 401 });

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    // 2. Verify KYC is APPROVED before allowing fund account creation
    const { data: kyc, error: kycErr } = await supabase
      .from('owner_kyc')
      .select('status')
      .eq('user_id', payload.sub)
      .maybeSingle();

    if (kycErr) {
      return NextResponse.json({ error: 'Failed to verify KYC status' }, { status: 500 });
    }

    if (!kyc || kyc.status !== 'APPROVED') {
      return NextResponse.json(
        { error: 'KYC must be approved before adding bank account' },
        { status: 403 }
      );
    }

    const { bank_account_number, ifsc_code, account_holder_name } = await req.json();

    if (!bank_account_number || !ifsc_code || !account_holder_name) {
      return NextResponse.json({ error: 'Missing bank account number, IFSC code, or account holder name' }, { status: 400 });
    }

    // 3. Create RazorpayX contact
    const contactRes = await fetch('https://api.razorpay.com/v1/contacts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Basic ${Buffer.from(
          `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
        ).toString('base64')}`,
      },
      body: JSON.stringify({
        name: account_holder_name,
        type: 'vendor',
        reference_id: payload.sub,
      }),
    });
    const contact = await contactRes.json();
    if (!contact.id) {
      console.error('[setup-fund-account] RazorpayX contact creation failed:', contact);
      return NextResponse.json({ error: 'Failed to create RazorpayX contact' }, { status: 500 });
    }

    // 4. Create fund account linked to contact
    const fundRes = await fetch('https://api.razorpay.com/v1/fund_accounts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Basic ${Buffer.from(
          `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
        ).toString('base64')}`,
      },
      body: JSON.stringify({
        contact_id: contact.id,
        account_type: 'bank_account',
        bank_account: {
          name: account_holder_name,
          ifsc: ifsc_code,
          account_number: bank_account_number,
        },
      }),
    });
    const fundAccount = await fundRes.json();
    if (!fundAccount.id) {
      console.error('[setup-fund-account] RazorpayX fund account creation failed:', fundAccount);
      return NextResponse.json({ error: 'Failed to create fund account' }, { status: 500 });
    }

    // 5. Save fund_account_id to profiles table
    const { error: profileUpdateErr } = await supabase
      .from('profiles')
      .update({
        fund_account_id: fundAccount.id,
        razorpay_contact_id: contact.id,
        bank_account_last4: bank_account_number.slice(-4),
        updated_at: new Date().toISOString(),
      })
      .eq('id', payload.sub);

    if (profileUpdateErr) {
      console.error('[setup-fund-account] Failed to update user profile with fund account ID:', profileUpdateErr);
      return NextResponse.json({ error: 'Failed to update user profile with fund account ID' }, { status: 500 });
    }

    return NextResponse.json({ success: true, fund_account_id: fundAccount.id });
  } catch (err: any) {
    console.error('[setup-fund-account] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message || 'Unexpected failure' }, { status: 500 });
  }
}
