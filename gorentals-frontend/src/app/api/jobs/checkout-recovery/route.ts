import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseKey) {
    throw new Error('CRITICAL: SUPABASE_SERVICE_ROLE_KEY is missing. Cannot execute checkout recovery.');
  }
  return createClient(supabaseUrl, supabaseKey);
}

export async function POST(req: Request) {
  try {
    // 1. Authenticate cron request
    const authHeader = req.headers.get('Authorization');
    const cronSecret = authHeader?.split(' ')[1] || req.headers.get('x-cron-secret');
    const expectedSecret = process.env.CRON_SECRET;

    if (!expectedSecret || cronSecret !== expectedSecret) {
      console.warn('[CRITICAL_ALERT] Checkout Recovery Cron unauthorized access attempt blocked.');
      return new Response('Unauthorized', { status: 401 });
    }

    const supabase = getSupabaseAdminClient();

    // 2. Query bookings in PENDING_PAYMENT status created between 15 and 45 minutes ago
    const fifteenMinsAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const fortyFiveMinsAgo = new Date(Date.now() - 45 * 60 * 1000).toISOString();

    const { data: abandonedBookings, error: fetchErr } = await supabase
      .from('bookings')
      .select(`
        id,
        created_at,
        listing:listings (
          title
        ),
        renter:users (
          id,
          email,
          full_name,
          phone
        )
      `)
      .eq('status', 'PENDING_PAYMENT')
      .is('recovery_sent_at', null)
      .lte('created_at', fifteenMinsAgo)
      .gte('created_at', fortyFiveMinsAgo);

    if (fetchErr) {
      console.error('[checkout-recovery] Database query failed:', fetchErr);
      return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    }

    console.info(`[checkout-recovery] Found ${abandonedBookings?.length || 0} abandoned checkout bookings ready for notification.`);

    let sentCount = 0;

    if (abandonedBookings && abandonedBookings.length > 0) {
      for (const booking of abandonedBookings) {
        try {
          const renter = booking.renter as any;
          const phone = renter?.phone || '';
          const name = renter?.full_name || renter?.email || 'Valued Renter';
          const itemTitle = (booking.listing as any)?.title || 'selected item';

          if (!phone) {
            console.warn(`[checkout-recovery] No phone number recorded for renter in booking ${booking.id}. Skipping.`);
            continue;
          }

          // Send simulated or real WhatsApp notification
          const msg = `Hi ${name}, still need that ${itemTitle}? Your dates are held for another 15 minutes! Complete your checkout now: https://gorentls.com/checkout/${booking.id}`;
          
          const twilioSid = process.env.TWILIO_ACCOUNT_SID;
          const twilioAuthToken = process.env.TWILIO_AUTH_TOKEN;
          const twilioFrom = process.env.TWILIO_FROM_PHONE; // e.g. whatsapp:+14155238886

          if (twilioSid && twilioAuthToken && twilioFrom) {
            // Real Twilio WhatsApp Call
            const auth = Buffer.from(`${twilioSid}:${twilioAuthToken}`).toString('base64');
            const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`, {
              method: 'POST',
              headers: {
                'Authorization': `Basic ${auth}`,
                'Content-Type': 'application/x-www-form-urlencoded'
              },
              body: new URLSearchParams({
                To: `whatsapp:${phone.startsWith('+') ? phone : '+91' + phone}`,
                From: twilioFrom.startsWith('whatsapp:') ? twilioFrom : `whatsapp:${twilioFrom}`,
                Body: msg
              })
            });

            if (!res.ok) {
              const errBody = await res.text();
              throw new Error(`Twilio API returned status ${res.status}: ${errBody}`);
            }
            console.info(`[checkout-recovery] Real WhatsApp notification sent via Twilio to ${phone} for booking ${booking.id}`);
          } else {
            // Log locally for sandbox/development auditing
            console.info(`[checkout-recovery] [SANDBOX SIMULATION] WhatsApp sent to ${phone}: ${msg}`);
          }

          // Update recovery_sent_at
          await supabase
            .from('bookings')
            .update({ recovery_sent_at: new Date().toISOString() })
            .eq('id', booking.id);

          sentCount++;
        } catch (bookingErr: any) {
          console.error(`[checkout-recovery] Failed to process booking ${booking.id}:`, bookingErr.message);
        }
      }
    }

    return NextResponse.json({ success: true, checked: abandonedBookings?.length || 0, sentCount });
  } catch (err: any) {
    console.error('[checkout-recovery] Cron crash error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message }, { status: 500 });
  }
}
