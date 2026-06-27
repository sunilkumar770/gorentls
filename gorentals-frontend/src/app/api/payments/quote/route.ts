// src/app/api/payments/quote/route.ts
import { NextResponse } from 'next/server';
import { verifyAndParseToken } from '@/utils/jwt';
import { getSupabaseServerClient } from '@/lib/supabase';
import { calcQuotePhase1 } from '@/lib/pricing';

export async function GET(req: Request) {
  try {
    // 1. Authenticate user
    const authHeader = req.headers.get('Authorization');
    const token = authHeader?.split(' ')[1];
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized', message: 'Missing Authorization header' }, { status: 401 });
    }

    const userClaims = await verifyAndParseToken(token);
    if (!userClaims) {
      return NextResponse.json({ error: 'Unauthorized', message: 'Invalid or expired token' }, { status: 401 });
    }

    // 2. Parse query parameters
    const { searchParams } = new URL(req.url);
    const listingId = searchParams.get('listingId');
    const startDateStr = searchParams.get('startDate');
    const endDateStr = searchParams.get('endDate');
    const advancePctParam = searchParams.get('advancePct');

    if (!listingId || !startDateStr || !endDateStr) {
      return NextResponse.json({ error: 'Bad Request', message: 'listingId, startDate, and endDate are required' }, { status: 400 });
    }

    // Parse dates
    const start = new Date(startDateStr);
    const end = new Date(endDateStr);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return NextResponse.json({ error: 'Bad Request', message: 'Invalid date format' }, { status: 400 });
    }

    const diffTime = end.getTime() - start.getTime();
    const days = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    if (days < 1) {
      return NextResponse.json({ error: 'Bad Request', message: 'End date must be after start date' }, { status: 400 });
    }

    // 3. Initialize Supabase client
    const supabase = getSupabaseServerClient(token);

    // 4. Fetch feature flags and listing
    const { data: flags, error: flagsError } = await supabase
      .from('feature_flags')
      .select('*')
      .eq('id', 'GLOBAL_FLAGS')
      .maybeSingle();

    if (flagsError) {
      console.error('[quote-api] Failed to fetch feature flags:', flagsError);
    }

    const { data: listing, error: listingError } = await supabase
      .from('listings')
      .select('*')
      .eq('id', listingId)
      .maybeSingle();

    if (listingError || !listing) {
      return NextResponse.json({ error: 'Not Found', message: 'Listing not found' }, { status: 404 });
    }

    // Resolve security deposit collection flag
    const depositsEnabled = flags ? flags.deposits_enabled : false;
    const securityDeposit = (depositsEnabled && listing.security_deposit)
      ? Number(listing.security_deposit)
      : 0;

    // 5. Resolve advance percentage minimum
    const { data: advanceRule, error: rpcError } = await supabase.rpc('get_advance_percent', {
      p_category_name: listing.category,
      p_city_name: listing.city || null,
      p_owner_id: listing.owner_id || null
    });

    if (rpcError) {
      console.error('[quote-api] RPC get_advance_percent failed:', rpcError);
    }

    const minPct = advanceRule ? (Number(advanceRule) / 100) : 0.20;

    // Handle user selected advance percentage, clamping to minimum rule
    let inputPct = advancePctParam ? parseFloat(advancePctParam) : minPct;
    if (isNaN(inputPct)) {
      inputPct = minPct;
    }
    const finalPct = Math.max(minPct, Math.min(1.0, inputPct));

    // 6. Generate Quote
    const pricePerDay = Number(listing.price_per_day || 0);
    const baseRental = pricePerDay * days;
    const quote = calcQuotePhase1(baseRental, securityDeposit, finalPct);

    // 7. Persist booking intent (draft)
    const { data: intent, error: intentError } = await supabase
      .from('booking_intents')
      .insert({
        renter_id: userClaims.sub,
        listing_id: listingId,
        start_date: startDateStr,
        end_date: endDateStr,
        total_days: days,
        rental_amount: quote.base,
        security_deposit: quote.deposit,
        total_amount: quote.total,
        advance_pct: finalPct,
        status: 'draft'
      })
      .select()
      .single();

    if (intentError || !intent) {
      console.error('[quote-api] Failed to save booking intent:', intentError);
      return NextResponse.json({ error: 'Internal Server Error', message: 'Failed to persist price quote' }, { status: 500 });
    }

    const expiresAt = new Date(new Date().getTime() + 15 * 60 * 1000).toISOString();

    // 8. Return response matching legacy Spring Boot model
    return NextResponse.json({
      quote_id: intent.id,
      pricing_version: 'v1',
      expires_at: expiresAt,
      base_rental: quote.base,
      platform_fee: quote.platformFee,
      gst: quote.gst,
      deposit: quote.deposit,
      advance_due: quote.advanceDue,
      remaining_due: quote.remainingDue,
      total_amount: quote.total,
      policy_version: '3-tier'
    });

  } catch (err: any) {
    console.error('[quote-api] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message || 'An unexpected error occurred' }, { status: 500 });
  }
}
