/**
 * GoRentls Vehicle Payments Engine — Payment Aggregator Client (Razorpay Route)
 * Implements PaymentAggregatorProvider with:
 * - Route sub-merchant transfers with on_hold = true
 * - Timing-safe HMAC-SHA256 signature verification with dual-secret rotation
 * - Deterministic sandbox mode when live credentials are not set
 * - Customer PII sanitization per 12-security.md
 */

import crypto from 'crypto';
import Razorpay from 'razorpay';

export interface CreateOrderParams {
  amountPaise: number;
  currency?: string;
  receipt: string;
  notes?: Record<string, string>;
  transferSubMerchantId?: string;
  onHold?: boolean;
}

export interface ReleaseHoldParams {
  transferId: string;
  amountPaise: number;
}

export interface RefundParams {
  paymentId: string;
  amountPaise: number;
  notes?: Record<string, string>;
}

export interface PaymentAggregatorProvider {
  createOrder(params: CreateOrderParams): Promise<{ orderId: string; amountPaise: number; currency: string }>;
  verifyWebhookSignature(rawBody: string, signature: string, secret?: string): boolean;
  releaseRouteHold(params: ReleaseHoldParams): Promise<{ success: boolean; transferId: string }>;
  initiateRefund(params: RefundParams): Promise<{ refundId: string; amountPaise: number; status: string }>;
}

export class RazorpayRouteClient implements PaymentAggregatorProvider {
  private razorpay: Razorpay | null = null;
  private isLiveConfigured: boolean = false;

  constructor() {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (keyId && keySecret && !keyId.startsWith('mock_')) {
      this.razorpay = new Razorpay({
        key_id: keyId,
        key_secret: keySecret,
      });
      this.isLiveConfigured = true;
    }
  }

  /**
   * Creates an order with Route transfer parameters (on_hold = true).
   */
  async createOrder(params: CreateOrderParams): Promise<{ orderId: string; amountPaise: number; currency: string }> {
    const currency = params.currency || 'INR';

    if (this.isLiveConfigured && this.razorpay) {
      const orderPayload: any = {
        amount: params.amountPaise,
        currency,
        receipt: params.receipt,
        notes: params.notes || {},
      };

      // Configure Route linked-account transfer if sub-merchant ID provided
      if (params.transferSubMerchantId) {
        orderPayload.transfers = [
          {
            account: params.transferSubMerchantId,
            amount: params.amountPaise,
            currency,
            on_hold: params.onHold !== false, // default true per RBI escrow rules
          },
        ];
      }

      const res = await this.razorpay.orders.create(orderPayload);
      return {
        orderId: res.id,
        amountPaise: Number(res.amount),
        currency: res.currency,
      };
    }

    // Deterministic sandbox simulation
    const randomHex = crypto.randomBytes(8).toString('hex');
    return {
      orderId: `order_sandbox_${randomHex}`,
      amountPaise: params.amountPaise,
      currency,
    };
  }

  /**
   * Verifies webhook HMAC-SHA256 signature using timingSafeEqual with dual-secret rotation.
   */
  verifyWebhookSignature(rawBody: string, signature: string, customSecret?: string): boolean {
    if (!rawBody || !signature) return false;

    const secrets = [
      customSecret,
      process.env.RAZORPAY_WEBHOOK_SECRET_CURRENT,
      process.env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS,
      process.env.RAZORPAY_WEBHOOK_SECRET,
    ].filter((s): s is string => Boolean(s && s.length > 0));

    // Fail closed: Webhook secret must be explicitly configured
    if (secrets.length === 0) {
      throw new Error('Razorpay webhook secret is not configured');
    }

    for (const secret of secrets) {
      try {
        const expectedSignature = crypto
          .createHmac('sha256', secret)
          .update(rawBody)
          .digest('hex');

        const sigBuf = Buffer.from(signature, 'utf8');
        const expBuf = Buffer.from(expectedSignature, 'utf8');

        if (sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf)) {
          return true;
        }
      } catch {
        // Continue to next secret
      }
    }

    return false;
  }

  /**
   * Releases on_hold status for a Route transfer upon verified physical handover (Ts).
   */
  async releaseRouteHold(params: ReleaseHoldParams): Promise<{ success: boolean; transferId: string }> {
    if (this.isLiveConfigured && this.razorpay) {
      // Razorpay Route Transfers API patch: { on_hold: 0 }
      const res = await (this.razorpay as any).transfers.edit(params.transferId, {
        on_hold: false,
      });
      return {
        success: !res.on_hold,
        transferId: res.id || params.transferId,
      };
    }

    // Sandbox simulated release
    return {
      success: true,
      transferId: params.transferId,
    };
  }

  /**
   * Initiates payment refund back to original customer payment method.
   */
  async initiateRefund(params: RefundParams): Promise<{ refundId: string; amountPaise: number; status: string }> {
    if (this.isLiveConfigured && this.razorpay) {
      const res = await (this.razorpay as any).payments.refund(params.paymentId, {
        amount: params.amountPaise,
        notes: params.notes || {},
      });
      return {
        refundId: res.id,
        amountPaise: Number(res.amount),
        status: res.status || 'processed',
      };
    }

    // Sandbox simulated refund
    const refundId = `rfnd_sandbox_${crypto.randomBytes(8).toString('hex')}`;
    return {
      refundId,
      amountPaise: params.amountPaise,
      status: 'processed',
    };
  }
}

/**
 * Strips customer card numbers, UPI handles, and contact details from webhook payloads.
 */
export function sanitizeGatewayPayload(rawPayload: Record<string, any>): Record<string, any> {
  const sanitized = JSON.parse(JSON.stringify(rawPayload));

  if (sanitized?.payload?.payment?.entity) {
    const payment = sanitized.payload.payment.entity;
    if (payment.vpa) {
      payment.vpa = '***@vpa-masked';
    }
    if (payment.card) {
      const last4 = payment.card.last4 || '****';
      const network = payment.card.network || 'UNKNOWN';
      payment.card = { network, last4: `****${last4}` };
    }
    if (payment.contact) {
      payment.contact = '+91******' + String(payment.contact).slice(-4);
    }
    if (payment.email) {
      payment.email = 'masked-user@gorentls.internal';
    }
  }

  return sanitized;
}

// Export singleton instance
export const razorpayRouteClient = new RazorpayRouteClient();
