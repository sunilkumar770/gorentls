import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import crypto from 'crypto';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import { createClient } from '@supabase/supabase-js';
import { getRazorpayKeys } from '@/lib/razorpay';
import { validateBankAccountInput } from '@/lib/bankingValidation';
import { encryptSensitiveField } from '@/lib/compliance/crypto';

export async function POST(req: NextRequest) {
  try {
    // 1. Auth check (Bearer header or gorentals_token cookie, falling back to @supabase/ssr session)
    const authHeader = req.headers.get('Authorization');
    const token = authHeader?.startsWith('Bearer ')
      ? authHeader.substring(7)
      : req.cookies.get('gorentals_token')?.value || req.cookies.get('token')?.value;

    let userId: string | null = null;
    if (token) {
      const payload = await verifyAndParseToken(token);
      if (!payload || isTokenExpired(payload)) {
        return NextResponse.json({ error: 'Unauthorized: invalid token' }, { status: 401 });
      }
      userId = payload.sub;
    } else {
      try {
        const { resolveServerAuthSession } = await import('@/lib/auth');
        const ssrSession = await resolveServerAuthSession();
        if (ssrSession?.userId) {
          userId = ssrSession.userId;
        }
      } catch {
        // ignore outside request context
      }
    }

    if (!userId) return NextResponse.json({ error: 'Unauthorized: missing token' }, { status: 401 });

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data: dbUser, error: dbErr } = await supabase
      .from('users')
      .select('user_type, is_active')
      .eq('id', userId)
      .maybeSingle();

    if (dbErr || !dbUser || dbUser.is_active === false || dbUser.is_active === null) {
      return NextResponse.json({ error: 'Forbidden: account deactivated or unavailable' }, { status: 403 });
    }

    const effectiveRole = String(dbUser.user_type || '').replace(/^ROLE_/, '').toUpperCase();

    if (!['OWNER', 'ADMIN', 'SUPER_ADMIN'].includes(effectiveRole)) {
      return NextResponse.json({ error: 'Forbidden: owner privileges required' }, { status: 403 });
    }

    // 2. Verify KYC is APPROVED across store and user profiles before allowing fund account creation
    const { data: storeProfile } = await supabase
      .from('store_onboarding_profiles')
      .select('onboarding_status')
      .eq('owner_user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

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

    const isApproved =
      storeProfile?.onboarding_status === 'APPROVED' ||
      kycApp?.status === 'APPROVED' ||
      userProfile?.kyc_status === 'APPROVED';

    if (!isApproved) {
      return NextResponse.json(
        { error: 'KYC must be approved before adding bank account' },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }
    const { bank_account_number, ifsc_code, account_holder_name } = body as Record<string, any>;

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

        const contact = await contactRes.json().catch(() => ({}));
        if (!contactRes.ok || !contact.id) {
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
      const fundAccount = await fundRes.json().catch(() => ({}));
      if (!fundRes.ok || !fundAccount.id) {
        console.error('[setup-fund-account] RazorpayX fund account creation failed:', fundAccount);
        return NextResponse.json({ error: 'Failed to create fund account' }, { status: 502 });
      }
      fundAccountId = fundAccount.id;
    }

    // 5. Update user_profiles
    const { error: profileUpdateErr } = await supabase
      .from('user_profiles')
      .update({
        razorpayx_contact_id: contactId,
        razorpayx_fund_account_id: fundAccountId,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId);

    if (profileUpdateErr) {
      console.error('[setup-fund-account] Failed to update user_profiles:', profileUpdateErr);
      return NextResponse.json({ error: 'Failed to update owner profile' }, { status: 500 });
    }

    // 6. Upsert into owner_payout_accounts (masked account number and reversible ciphertext vaulting - no plaintext)
    const vaultHashKey = process.env.VAULT_HASH_KEY || process.env.ENCRYPTION_KEY;
    if (!vaultHashKey) {
      console.error('[CRITICAL_SECURITY] Neither VAULT_HASH_KEY nor ENCRYPTION_KEY is configured in the server environment.');
      return NextResponse.json(
        { error: 'Server vault configuration error' },
        { status: 500 }
      );
    }

    const maskedAccountNumber = `••••${cleanAccount.slice(-4)}`;
    const accountNumberHash = crypto.createHmac('sha256', vaultHashKey).update(cleanAccount).digest('hex');
    const encryptedAccount = encryptSensitiveField(cleanAccount);

    const { error: payoutErr } = await supabase
      .from('owner_payout_accounts')
      .upsert({
        owner_id: userId,
        account_type: 'BANK',
        fund_account_id: fundAccountId,
        account_number: null,
        bank_account_number_masked: maskedAccountNumber,
        account_number_hash: accountNumberHash,
        account_number_ciphertext: encryptedAccount.ciphertext,
        ifsc: cleanIfsc,
        status: 'VERIFIED',
        verified_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'owner_id' });

    if (payoutErr) {
      console.error('[setup-fund-account] Failed to upsert owner_payout_accounts:', payoutErr);
      return NextResponse.json({ error: 'Failed to save payout account' }, { status: 500 });
    }

    const { error: onboardingSyncErr } = await supabase
      .from('store_onboarding_profiles')
      .update({
        payment_status: 'PAYMENT_ENABLED',
        updated_at: new Date().toISOString(),
      })
      .eq('owner_user_id', userId);

    if (onboardingSyncErr) {
      console.warn('[setup-fund-account] Failed to sync store_onboarding_profiles:', onboardingSyncErr.message);
    }

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/payouts');
    revalidatePath('/owner');
    revalidatePath('/owner/payouts');

    return NextResponse.json({ success: true, fund_account_id: fundAccountId, contact_id: contactId });
  } catch (err: any) {
    console.error('[setup-fund-account] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: 'Unexpected failure' }, { status: 500 });
  }
}
