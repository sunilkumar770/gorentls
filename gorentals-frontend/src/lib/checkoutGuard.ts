/**
 * GoRentls Checkout State Guard
 * File: src/lib/checkoutGuard.ts
 * Resolves deterministic checkout & payment states for web and mobile clients.
 */

export type CheckoutState =
  | 'AWAITING_PAYMENT'
  | 'PAYMENT_PROCESSING'
  | 'CONFIRMED'
  | 'FAILED'
  | 'EXPIRED'
  | 'CANCELLED';

export interface CheckoutStateResult {
  state: CheckoutState;
  bookingId: string;
  orderId?: string;
  paymentId?: string;
  isTerminal: boolean;
  canRetry: boolean;
  message: string;
}

export function resolveCheckoutState(booking: any, payment?: any): CheckoutStateResult {
  const status = (booking?.booking_status || booking?.status || '').toUpperCase();
  const paymentStatus = (payment?.status || booking?.payment_status || '').toUpperCase();

  if (status === 'CONFIRMED' || status === 'HANDED_OVER' || status === 'COMPLETED') {
    return {
      state: 'CONFIRMED',
      bookingId: booking?.id,
      orderId: booking?.payment_order_id || booking?.razorpay_order_id,
      paymentId: payment?.razorpay_payment_id || booking?.payment_id,
      isTerminal: true,
      canRetry: false,
      message: 'Booking successfully confirmed',
    };
  }

  if (
    status === 'EXPIRED' ||
    (booking?.expires_at && new Date(booking.expires_at).getTime() < Date.now())
  ) {
    return {
      state: 'EXPIRED',
      bookingId: booking?.id,
      orderId: booking?.payment_order_id,
      isTerminal: true,
      canRetry: true,
      message: 'Reservation hold has expired. Please initiate a new checkout.',
    };
  }

  if (status === 'CANCELLED' || paymentStatus === 'FAILED') {
    return {
      state: 'FAILED',
      bookingId: booking?.id,
      orderId: booking?.payment_order_id,
      isTerminal: true,
      canRetry: true,
      message: 'Payment failed or was cancelled.',
    };
  }

  if (paymentStatus === 'PROCESSING' || paymentStatus === 'AUTHORIZED') {
    return {
      state: 'PAYMENT_PROCESSING',
      bookingId: booking?.id,
      orderId: booking?.payment_order_id,
      isTerminal: false,
      canRetry: false,
      message: 'Payment is currently processing.',
    };
  }

  return {
    state: 'AWAITING_PAYMENT',
    bookingId: booking?.id,
    orderId: booking?.payment_order_id,
    isTerminal: false,
    canRetry: true,
    message: 'Awaiting customer payment capture.',
  };
}
