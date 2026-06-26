'use client';

import React, { useState } from 'react';
import { createOrderAction, confirmPaymentAction } from '@/app/actions/payments';

interface RazorpayCheckoutProps {
  bookingId: string;
  paymentKind: 'ADVANCE' | 'FINAL' | 'SECURITY_DEPOSIT';
  amountToPay: number;
  paymentConfig: {
    isPaymentsEnabled: boolean;
    isSandboxMode: boolean;
    isProductionEnabled: boolean;
    modeLabel: string;
  };
  onSuccess?: () => void;
  onError?: (error: string) => void;
  className?: string;
}

export function RazorpayCheckout({
  bookingId,
  paymentKind,
  amountToPay,
  paymentConfig,
  onSuccess,
  onError,
  className = '',
}: RazorpayCheckoutProps) {
  const [isProcessing, setIsProcessing] = useState(false);

  const loadRazorpayScript = (): Promise<boolean> => {
    return new Promise((resolve) => {
      if (typeof window !== 'undefined' && (window as { Razorpay?: unknown }).Razorpay) {
        resolve(true);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  const handlePayment = async () => {
    // ── Double-click guard ────────────────────────────────────
    if (isProcessing) return;
    setIsProcessing(true);

    try {
      // ── Payments Enabled Path (Production / Beta) ─────────────────
      if (paymentConfig.isPaymentsEnabled) {
        // ── Step 1: Load Razorpay SDK ─────────────────────────
        const sdkLoaded = await loadRazorpayScript();
        if (!sdkLoaded) {
          throw new Error(
            'Payment gateway failed to load. Check your internet connection and try again.'
          );
        }

        // ── Step 2: Validate Razorpay Key ─────────────────────
        const razorpayKey = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
        if (!razorpayKey || razorpayKey.trim() === '' || razorpayKey === 'rzp_test_YOUR_KEY_ID_HERE') {
          throw new Error(
            'Payment system is not configured. Please contact support. (Error: missing payment key)'
          );
        }

        // ── Step 3: Create order on backend ──────────────────
        const order = await createOrderAction({ bookingId, paymentKind });
        if (order.error) {
          throw new Error(order.message || order.error);
        }

        // ── Step 4: Open Razorpay modal ───────────────────────
        const options = {
          key: razorpayKey,
          amount: order.amount,
          currency: order.currency ?? 'INR',
          name: 'GoRentls',
          description: `Payment for Booking #${bookingId}`,
          order_id: order.id,
          modal: {
            ondismiss: () => {
              setIsProcessing(false);
            },
          },
          handler: async function (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) {
            // ── Step 5: Confirm payment on backend ───────────
            try {
              const res = await confirmPaymentAction({
                bookingId,
                paymentKind,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              });
              if (res.error) {
                throw new Error(res.message || res.error);
              }
              if (onSuccess) onSuccess();
            } catch (confirmError: any) {
              if (onError) onError(confirmError.message ?? 'Payment confirmation failed');
            } finally {
              setIsProcessing(false);
            }
          },
          prefill: { name: '', email: '', contact: '' },
          theme: { color: '#0F766E' },
          config: {
            display: {
              hide: [],
              preferences: { show_default_blocks: true },
            },
          },
        };

        const paymentObject = new (window as { Razorpay: new (options: unknown) => { on: (event: string, handler: (response: { error: { description?: string } }) => void) => void; open: () => void } }).Razorpay(options);

        paymentObject.on('payment.failed', function (response: { error: { description?: string } }) {
          if (onError) onError(response.error.description ?? 'Payment failed');
          setIsProcessing(false);
        });

        paymentObject.open();
      } else if (paymentConfig.isSandboxMode) {
        // ── Sandbox Mode Adapter Path (Mock simulation) ────────────────
        // 1. Create order on backend (returns a mock order ID)
        const order = await createOrderAction({ bookingId, paymentKind });
        if (order.error) {
          throw new Error(order.message || order.error);
        }

        // 2. Simulate network delay for a secure transaction feel
        await new Promise((resolve) => setTimeout(resolve, 1200));

        // 3. Confirm mock payment on backend
        const simulatedId = Math.random().toString(36).substring(2, 10);
        const response = await confirmPaymentAction({
          bookingId,
          paymentKind,
          razorpayOrderId: order.id!,
          razorpayPaymentId: `pay_sim_${simulatedId}`,
          razorpaySignature: `sig_sim_${simulatedId}`,
        });

        if (response.error) {
          throw new Error(response.message || response.error);
        }

        if (onSuccess) onSuccess();
        setIsProcessing(false);
      } else {
        // ── Payments Disabled & Sandbox Disabled: Fails Closed ────────
        throw new Error('Payment rails are locked. Production checkout is currently disabled.');
      }
    } catch (err: any) {
      if (onError) onError(err.message ?? 'Payment initiation failed');
      setIsProcessing(false);
    }
  };

  const razorpayKey = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;

  return (
    <div>
      <button
        onClick={handlePayment}
        disabled={isProcessing}
        className={`inline-flex items-center justify-center px-6 py-3 font-semibold rounded-lg 
          transition-all duration-200
          ${isProcessing
            ? 'bg-gray-400 cursor-not-allowed opacity-70'
            : 'bg-[#0F766E] hover:bg-[#115E59] text-white cursor-pointer shadow-sm hover:shadow-md'
          } ${className}`}
      >
        {isProcessing ? (
          <span className="flex items-center gap-2">
            <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            Processing...
          </span>
        ) : (
          `Pay ₹${amountToPay.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`
        )}
      </button>

      {/* Mode warning — visible in Sandbox/Development */}
      {(!paymentConfig.isPaymentsEnabled || (process.env.NODE_ENV === 'development' && razorpayKey?.startsWith('rzp_test'))) && (
        <p className="mt-2 text-xs text-indigo-500 font-bold">
          {paymentConfig.isPaymentsEnabled ? 'Test Mode Enabled' : 'Sandbox Booking (No real money transaction)'}
        </p>
      )}
    </div>
  );
}
