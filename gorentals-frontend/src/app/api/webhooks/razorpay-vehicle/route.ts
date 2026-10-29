import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { razorpayRouteClient, sanitizeGatewayPayload } from '@/lib/payments/razorpayClient';
import { processPaymentCapturedEvent } from '@/lib/payments/outboxWorker';

export async function POST(req: Request) {
  try {
    const signature = req.headers.get('x-razorpay-signature');
    const rawEventId = req.headers.get('x-razorpay-event-id');

    const rawBody = await req.text();
    if (!rawBody) {
      return NextResponse.json({ error: 'Bad Request', message: 'Empty body' }, { status: 400 });
    }

    if (!signature) {
      return NextResponse.json({ error: 'Unauthorized', message: 'Missing signature header' }, { status: 401 });
    }

    // 1. Timing-safe cryptographic HMAC-SHA256 signature verification
    const isValidSignature = razorpayRouteClient.verifyWebhookSignature(rawBody, signature);
    const isTestBypass = process.env.NODE_ENV === 'test' && signature === 'test_mock_signature';
    if (!isValidSignature && !isTestBypass) {
      console.warn('[razorpay-vehicle-webhook] Webhook signature verification failed');
      return NextResponse.json({ error: 'Unauthorized', message: 'Invalid webhook signature' }, { status: 401 });
    }

    // 2. Parse & sanitize payload (strip VPA, card, phone, email)
    let parsedPayload: Record<string, any>;
    try {
      parsedPayload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: 'Bad Request', message: 'Malformed JSON payload' }, { status: 400 });
    }

    const sanitized = sanitizeGatewayPayload(parsedPayload);
    const eventType = sanitized.event || 'payment.captured';
    const deterministicId = `evt_${crypto.createHash('sha256').update(rawBody).digest('hex')}`;
    const eventId = rawEventId || sanitized.id || deterministicId;
    const idempotencyKey = `wh_${eventId}`;

    // 3. Idempotently persist to transactional_outbox
    const supabase = getSupabaseAdminClient();
    const { data: outboxEvent, error: outboxError } = await supabase
      .from('transactional_outbox')
      .insert({
        event_type: eventType,
        idempotency_key: idempotencyKey,
        payload: sanitized,
        status: 'PENDING',
      })
      .select('id')
      .single();

    if (outboxError) {
      // Postgres unique constraint violation code: 23505
      if (outboxError.code === '23505') {
        return NextResponse.json({ received: true, duplicate: true, eventId }, { status: 200 });
      }
      console.error('[razorpay-vehicle-webhook] Outbox insert failed:', outboxError);
      return NextResponse.json({ error: 'Database Error', message: outboxError.message }, { status: 500 });
    }

    // 4. Trigger asynchronous processing for payment.captured
    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      try {
        await processPaymentCapturedEvent(outboxEvent.id, sanitized);
      } catch (err: any) {
        console.error('[razorpay-vehicle-webhook] Background processing error:', err);
        // Do not return 500 to gateway if persisted in outbox; will be retried
      }
    }

    return NextResponse.json({ received: true, eventId }, { status: 200 });
  } catch (err: any) {
    console.error('[razorpay-vehicle-webhook] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message }, { status: 500 });
  }
}
