'use client';

import React, { useState } from 'react';
import { Profile } from '@/types';
import { createSubscriptionOrderAction, verifySubscriptionPaymentAction } from '@/app/actions/subscriptions';
import { Typography } from '@/components/ui/Typography';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';

interface SubscribeClientProps {
  user: Profile;
}

export function SubscribeClient({ user }: SubscribeClientProps) {
  const [selectedPlan, setSelectedPlan] = useState<'RENTER_PREMIUM' | 'OWNER_PRO'>('RENTER_PREMIUM');
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const isAlreadySubscribed = user.subscriptionStatus === 'ACTIVE';
  const currentPlan = user.planType;

  const loadRazorpayScript = (): Promise<boolean> => {
    return new Promise((resolve) => {
      if (typeof window !== 'undefined' && (window as any).Razorpay) {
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

  const handleSubscribe = async (planType: 'RENTER_PREMIUM' | 'OWNER_PRO') => {
    if (isProcessing) return;
    setIsProcessing(true);
    setError(null);

    try {
      const sdkLoaded = await loadRazorpayScript();
      if (!sdkLoaded) {
        throw new Error('Payment gateway failed to load. Check your internet connection.');
      }

      const razorpayKey = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
      if (!razorpayKey || razorpayKey === 'rzp_test_YOUR_KEY_ID_HERE') {
        throw new Error('Payment system is not configured. (Error: missing key)');
      }

      const order = await createSubscriptionOrderAction({ planType });

      const options = {
        key: razorpayKey,
        amount: order.amount,
        currency: order.currency ?? 'INR',
        name: 'GoRentls Premium',
        description: `Upgrade to ${planType === 'RENTER_PREMIUM' ? 'Renter Premium' : 'Owner Pro'}`,
        order_id: order.id,
        modal: {
          ondismiss: () => {
            setIsProcessing(false);
          },
        },
        handler: async function (response: any) {
          try {
            await verifySubscriptionPaymentAction({
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
            setSuccess(true);
            setTimeout(() => {
              window.location.href = '/dashboard';
            }, 2500);
          } catch (verifyError: any) {
            setError(verifyError.message ?? 'Subscription payment confirmation failed');
            setIsProcessing(false);
          }
        },
        prefill: {
          name: user.fullName || '',
          email: user.email || '',
          contact: user.phone || '',
        },
        theme: { color: '#9d4300' },
      };

      const paymentObject = new (window as any).Razorpay(options);
      paymentObject.open();
    } catch (err: any) {
      setError(err.message || 'Payment initiation failed');
      setIsProcessing(false);
    }
  };

  const plans = [
    {
      id: 'RENTER_PREMIUM' as const,
      name: 'Renter Premium',
      price: 399,
      subtitle: 'Unlock deposit-free rentals & boost trust',
      features: [
        'Zero Security Deposit on eligible items',
        '2x Trust Score multiplier (faster approvals)',
        'Priority Chat & Support responses',
        'Verified Premium Badge on profile',
        'Exclusive early access to new listings',
      ],
      color: 'from-amber-500/10 to-orange-500/10',
      badgeColor: 'bg-orange-500/15 text-orange-700',
    },
    {
      id: 'OWNER_PRO' as const,
      name: 'Owner Pro',
      price: 799,
      subtitle: 'Maximize earnings & list with visibility',
      features: [
        'Priority listing placement & 0% Owner Fees forever',
        'Featured Listings boost (top of search results)',
        'Advanced Analytics & booking dashboards',
        'Automated owner verification checkmark',
        'Bulk listing manager integrations',
      ],
      color: 'from-purple-500/10 to-indigo-500/10',
      badgeColor: 'bg-purple-500/15 text-purple-700',
    },
  ];

  return (
    <div className="max-w-4xl mx-auto px-4 py-12 md:py-16 bg-surface-base dark:bg-surface-base/40 rounded-3xl min-h-screen text-slate-900 dark:text-slate-100">
      {/* Title */}
      <div className="text-center space-y-4 mb-12 animate-in fade-in slide-in-from-top-4 duration-300">
        <div className="inline-flex items-center gap-2 px-4 py-1 rounded-full bg-amber-100/80 text-amber-800 dark:bg-amber-950/30 dark:text-amber-400 text-xs font-semibold uppercase tracking-wider border border-amber-200/30">
          👑 GoRentls Premium
        </div>
        <Typography variant="h1" className="font-manrope text-3xl md:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white">
          Supercharge Your Experience
        </Typography>
        <Typography variant="body-lg" className="max-w-xl mx-auto text-slate-600 dark:text-slate-400 font-inter">
          Choose a tailored upgrade to unlock premium perks, instant automated payouts, and exclusive credentials.
        </Typography>
      </div>

      {isAlreadySubscribed && (
        <div className="mb-8 p-6 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/30 rounded-2xl shadow-[0px_12px_32px_rgba(16,185,129,0.06)] flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="text-3xl">✨</span>
            <div>
              <Typography variant="h4" className="text-emerald-900 dark:text-emerald-300 font-semibold">
                Active Subscription: {currentPlan === 'OWNER_PRO' ? 'Owner Pro' : 'Renter Premium'}
              </Typography>
              <Typography variant="body-sm" className="text-emerald-700 dark:text-emerald-400">
                Your benefits are active. Expiry: {user.subscriptionExpiry ? new Date(user.subscriptionExpiry).toLocaleDateString() : 'N/A'}
              </Typography>
            </div>
          </div>
          <Button asChild variant="success" className="rounded-full font-bold px-6 shadow-sm">
            <a href="/dashboard">Go to Dashboard</a>
          </Button>
        </div>
      )}

      {success && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-[100] flex items-center justify-center p-4">
          <div className="bg-surface-lowest dark:bg-slate-900 p-8 rounded-3xl max-w-sm w-full text-center space-y-4 shadow-2xl border border-border-subtle dark:border-slate-800">
            <div className="w-16 h-16 bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center mx-auto text-3xl animate-bounce">
              ✓
            </div>
            <Typography variant="h3" className="font-manrope font-bold text-slate-900 dark:text-white">
              Upgrade Complete!
            </Typography>
            <Typography variant="body-sm" className="text-slate-500 dark:text-slate-400">
              Thank you for upgrading! We are unlocking your premium perks and redirecting you...
            </Typography>
          </div>
        </div>
      )}

      {error && (
        <div className="mb-6 p-4 bg-rose-50 dark:bg-rose-950/20 text-rose-800 dark:text-rose-400 rounded-xl text-sm font-medium shadow-[0px_8px_24px_rgba(244,63,94,0.05)] border border-rose-100 dark:border-rose-900/30">
          ⚠️ {error}
        </div>
      )}

      {/* Grid of Plans */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-stretch">
        {plans.map((plan) => {
          const isSelected = selectedPlan === plan.id;
          const isCurrentActive = isAlreadySubscribed && currentPlan === plan.id;

          return (
            <div
              key={plan.id}
              onClick={() => setSelectedPlan(plan.id)}
              className={`group flex flex-col justify-between rounded-3xl p-8 transition-all duration-300 cursor-pointer relative bg-surface-lowest dark:bg-surface-subtle border-2
                ${isSelected 
                  ? 'border-brand-primary dark:border-brand-500 shadow-[0px_20px_48px_rgba(79,70,229,0.08)] scale-[1.01]' 
                  : 'border-border-subtle/50 dark:border-slate-800/80 shadow-[0px_12px_32px_rgba(11,28,48,0.02)] opacity-90 hover:opacity-100 hover:scale-[1.005]'
                }
              `}
            >
              {isSelected && (
                <div className="absolute top-0 right-0 w-24 h-24 overflow-hidden rounded-tr-[22px] pointer-events-none">
                  <div className="absolute top-4 right-[-24px] w-24 bg-brand-primary text-white text-[10px] font-bold py-1 text-center rotate-45 uppercase tracking-wider shadow-sm">
                    Selected
                  </div>
                </div>
              )}

              <div className="space-y-6">
                {/* Header */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                      plan.id === 'OWNER_PRO' ? 'bg-purple-100 text-purple-700 dark:bg-purple-950/30 dark:text-purple-400' : 'bg-orange-100 text-orange-700 dark:bg-orange-950/30 dark:text-orange-400'
                    }`}>
                      {plan.id === 'OWNER_PRO' ? 'Earn More' : 'Rent Smarter'}
                    </span>
                    {isCurrentActive && (
                      <span className="text-xs bg-emerald-100 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-400 font-bold px-2 py-0.5 rounded-full">
                        Current Plan
                      </span>
                    )}
                  </div>
                  <Typography variant="h3" className="font-manrope font-bold text-2xl group-hover:text-brand-primary dark:group-hover:text-brand-400 text-slate-900 dark:text-white transition-colors">
                    {plan.name}
                  </Typography>
                  <Typography variant="body-sm" className="text-slate-500 dark:text-slate-400 font-inter">
                    {plan.subtitle}
                  </Typography>
                </div>

                {/* Pricing */}
                <div className="flex items-baseline gap-1">
                  <span className="text-4xl md:text-5xl font-extrabold tracking-tight font-manrope text-slate-900 dark:text-white">₹{plan.price}</span>
                  <span className="text-slate-550 dark:text-slate-400 font-medium font-inter">/ month</span>
                </div>

                {/* Divider (Ambient border) */}
                <div className="h-[1px] bg-slate-100 dark:bg-slate-800/80 w-full" />

                {/* Features */}
                <ul className="space-y-4 font-inter">
                  {plan.features.map((feature, i) => (
                    <li key={i} className="flex items-start gap-3 text-sm text-slate-600 dark:text-slate-350">
                      <span className="text-emerald-500 dark:text-emerald-400 shrink-0 text-base">✦</span>
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Action Button */}
              <div className="mt-8 pt-4">
                <Button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSubscribe(plan.id);
                  }}
                  disabled={isProcessing || isCurrentActive}
                  className={`w-full py-4 rounded-full font-bold transition-all duration-200 border-none
                    ${isCurrentActive 
                      ? 'bg-slate-100 text-slate-400 cursor-not-allowed dark:bg-slate-800 dark:text-slate-500'
                      : isSelected
                        ? 'bg-brand-primary hover:bg-brand-hover text-white shadow-md'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200'
                    }
                  `}
                >
                  {isProcessing && isSelected ? (
                    <span className="flex items-center justify-center gap-2">
                      <svg className="animate-spin h-4 w-4 text-white" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                      </svg>
                      Upgrading...
                    </span>
                  ) : isCurrentActive ? (
                    'Active Plan'
                  ) : (
                    `Upgrade to ${plan.name}`
                  )}
                </Button>
                {plan.id === 'RENTER_PREMIUM' && (
                  <p className="text-center text-[10px] text-slate-400 dark:text-slate-500 mt-2">
                    Security deposits are waived upon credit score/trust validation.
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Trust section */}
      <div className="mt-16 bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/50 dark:border-slate-850 rounded-3xl p-8 text-center space-y-4 shadow-[0px_12px_32px_rgba(11,28,48,0.03)]">
        <div className="text-2xl">🔒</div>
        <Typography variant="h4" className="font-manrope font-bold text-slate-900 dark:text-white">
          Secure Payment & Verification
        </Typography>
        <Typography variant="body-sm" className="max-w-md mx-auto text-slate-500 dark:text-slate-450 font-inter">
          Payments are processed securely via Razorpay with 256-bit encryption. Canceling or switching plans is available at any time from your settings panel.
        </Typography>
      </div>
    </div>
  );
}
