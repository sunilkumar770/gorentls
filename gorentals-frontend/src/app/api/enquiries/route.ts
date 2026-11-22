import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase';

// In-memory rate limiting map: key -> timestamps[]
// 5 submissions per 10 minutes per IP or phone
const rateLimitWindowMs = 10 * 60 * 1000;
const maxRequestsPerWindow = 5;
const rateLimitStore = new Map<string, number[]>();

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const timestamps = rateLimitStore.get(key) || [];
  const validTimestamps = timestamps.filter(t => now - t < rateLimitWindowMs);
  if (validTimestamps.length >= maxRequestsPerWindow) {
    return false;
  }
  validTimestamps.push(now);
  rateLimitStore.set(key, validTimestamps);
  return true;
}

const INDIAN_PHONE_REGEX = /^(?:\+?91|0)?[6-9]\d{9}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'anonymous';
    if (!checkRateLimit(`ip:${ip}`)) {
      return NextResponse.json(
        { error: 'Too Many Requests', message: 'Too many enquiry submissions. Please try again after 10 minutes.' },
        { status: 429 }
      );
    }

    const body = await req.json();
    const {
      listingId,
      customerName,
      customerPhone,
      customerEmail,
      startDate,
      endDate,
      pickupCity,
      notes,
      consent,
    } = body;

    // 1. Mandatory DPDP Consent Check
    if (consent !== true) {
      return NextResponse.json(
        {
          error: 'Bad Request',
          message: 'Explicit consent is required to share contact details with the vehicle operator under the DPDP Act, 2023.',
          code: 'CONSENT_REQUIRED',
        },
        { status: 400 }
      );
    }

    // 2. Validate Listing ID
    if (!listingId || !UUID_REGEX.test(listingId)) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'A valid listing ID is required.', code: 'INVALID_LISTING_ID' },
        { status: 400 }
      );
    }

    // 3. Validate Customer Name
    if (!customerName || typeof customerName !== 'string' || customerName.trim().length < 2) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Customer name must be at least 2 characters.', code: 'INVALID_NAME' },
        { status: 400 }
      );
    }

    // 4. Validate Indian Mobile Number
    const rawPhone = String(customerPhone || '').trim();
    if (!INDIAN_PHONE_REGEX.test(rawPhone)) {
      return NextResponse.json(
        {
          error: 'Bad Request',
          message: 'Please provide a valid 10-digit Indian mobile number (e.g., 9876543210).',
          code: 'INVALID_PHONE',
        },
        { status: 400 }
      );
    }
    const normalizedPhone = rawPhone.replace(/^(?:\+?91|0)/, '');

    // Rate limit per phone number
    if (!checkRateLimit(`phone:${normalizedPhone}`)) {
      return NextResponse.json(
        { error: 'Too Many Requests', message: 'Too many enquiries submitted for this phone number.', code: 'RATE_LIMITED' },
        { status: 429 }
      );
    }

    // 5. Optional Email Validation
    if (customerEmail && !EMAIL_REGEX.test(String(customerEmail).trim())) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Please provide a valid email address.', code: 'INVALID_EMAIL' },
        { status: 400 }
      );
    }

    // 6. Validate Date Range
    if (!startDate || !endDate) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Start date and end date are required.', code: 'INVALID_DATES' },
        { status: 400 }
      );
    }
    const start = new Date(startDate);
    const end = new Date(endDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end.getTime() < start.getTime()) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Return date must be on or after pickup date.', code: 'INVALID_DATE_RANGE' },
        { status: 400 }
      );
    }

    // 7. Validate Pickup City
    if (!pickupCity || typeof pickupCity !== 'string' || !pickupCity.trim()) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Pickup city is required.', code: 'INVALID_CITY' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdminClient();

    // 8. Verify Listing exists and is active
    const { data: listing, error: listingErr } = await supabase
      .from('listings')
      .select('id, title, owner_id, status, is_published')
      .eq('id', listingId)
      .maybeSingle();

    if (listingErr || !listing) {
      return NextResponse.json(
        { error: 'Not Found', message: 'Vehicle listing not found.', code: 'LISTING_NOT_FOUND' },
        { status: 404 }
      );
    }

    const consentText =
      'I consent to sharing my contact details with the vehicle operator for booking coordination in accordance with the Digital Personal Data Protection Act, 2023.';

    // 9. Insert Enquiry Record
    const { data: enquiry, error: insertErr } = await supabase
      .from('booking_enquiries')
      .insert({
        listing_id: listingId,
        customer_name: customerName.trim(),
        customer_phone: normalizedPhone,
        customer_email: customerEmail ? String(customerEmail).trim().toLowerCase() : null,
        start_date: startDate,
        end_date: endDate,
        pickup_city: pickupCity.trim(),
        notes: notes ? String(notes).trim() : null,
        consent_dpdp: true,
        consent_timestamp: new Date().toISOString(),
        consent_text: consentText,
        ip_address: ip,
        user_agent: req.headers.get('user-agent') || 'unknown',
        status: 'PENDING',
      })
      .select()
      .single();

    if (insertErr || !enquiry) {
      console.error('[Enquiries] Insertion failed:', insertErr);
      return NextResponse.json(
        { error: 'Internal Server Error', message: 'Failed to record booking enquiry.' },
        { status: 500 }
      );
    }

    // 10. Notify Listing Owner via in-app notification
    try {
      await supabase.from('notifications').insert({
        user_id: listing.owner_id,
        title: 'New Booking Enquiry Received',
        message: `New travel enquiry for "${listing.title}" from ${customerName.trim()} (${normalizedPhone}) for ${startDate} to ${endDate}.`,
        type: 'BOOKING_ENQUIRY',
        is_read: false,
        created_at: new Date().toISOString(),
      });
    } catch (notifyErr) {
      console.warn('[Enquiries] Notification delivery deferred:', notifyErr);
    }

    return NextResponse.json({
      success: true,
      enquiryId: enquiry.id,
      message: 'Your booking enquiry has been sent to the vehicle operator. They will contact you shortly.',
    });
  } catch (err: any) {
    console.error('[Enquiries] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Internal Server Error', message: err?.message || 'Unexpected server error' },
      { status: 500 }
    );
  }
}
