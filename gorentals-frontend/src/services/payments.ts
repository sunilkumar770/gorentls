import { createOrderAction, confirmPaymentAction } from '@/app/actions/payments';

export interface CreateOrderRequest {
  bookingId: string;
  paymentKind: 'ADVANCE' | 'FINAL' | 'SECURITY_DEPOSIT';
}

export interface CreateOrderResponse {
  id: string;              // Razorpay order_id
  amount: number;            // in paise
  currency: string;          // INR
  receipt: string;
  notes?: Record<string, string>;
}

export interface ConfirmPaymentRequest {
  bookingId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  paymentKind: 'ADVANCE' | 'FINAL' | 'SECURITY_DEPOSIT';
}

export async function createOrder(
  bookingId: string,
  paymentKind: 'ADVANCE' | 'FINAL' | 'SECURITY_DEPOSIT' = 'ADVANCE'
): Promise<CreateOrderResponse> {
  const result = await createOrderAction({ bookingId, paymentKind });
  if (result.error) throw new Error(result.error);
  return {
    id: result.id!,
    amount: result.amount!,
    currency: result.currency!,
    receipt: result.receipt!,
    notes: result.notes,
  };
}

export async function confirmPayment(
  data: ConfirmPaymentRequest
): Promise<{ status: string; bookingId: string; escrowStatus: string }> {
  const result = await confirmPaymentAction(data);
  if (result.error || !result.data) throw new Error(result.error || 'Unknown error');
  return {
    status: result.data.status,
    bookingId: result.data.bookingId,
    escrowStatus: result.data.escrowStatus || '',
  };
}
