'use client';

import React, { useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useRouter } from 'next/navigation';
import { createSubscriptionOrderAction, verifySubscriptionPaymentAction } from '@/app/actions/subscriptions';
import { Check, Shield, Star, Zap } from 'lucide-react';
import { motion } from 'framer-motion';

export default function SubscribePage() {
  const { isLoading } = useAuth();
  const router = useRouter();

  React.useEffect(() => {
    if (!isLoading) {
      router.replace('/dashboard');
    }
  }, [isLoading, router]);

  return <div className="min-h-screen flex items-center justify-center bg-[#fff8f6]">Loading...</div>;
}

export function LegacySubscribePage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [isProcessing, setIsProcessing] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<'RENTER_PREMIUM' | 'OWNER_PRO' | null>(null);

  if (isLoading) return <div className="min-h-screen flex items-center justify-center bg-[#fff8f6]">Loading...</div>;
  if (!user) {
    router.push('/login?redirect=/subscribe');
    return null;
  }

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
    setSelectedPlan(planType);
    setIsProcessing(true);

    try {
      const sdkLoaded = await loadRazorpayScript();
      if (!sdkLoaded) throw new Error('Payment gateway failed to load.');

      const razorpayKey = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
      if (!razorpayKey) throw new Error('Payment system is not configured.');

      const order = await createSubscriptionOrderAction({ planType });

      const options = {
        key: razorpayKey,
        amount: order.amount,
        currency: order.currency ?? 'INR',
        name: 'GoRentls Premium',
        description: `Subscription to ${planType}`,
        order_id: order.id,
        handler: async function (response: any) {
          try {
            await verifySubscriptionPaymentAction({
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
            window.location.href = '/dashboard'; // Force full reload to update context
          } catch (err) {
            alert('Payment verification failed.');
            setIsProcessing(false);
            setSelectedPlan(null);
          }
        },
        modal: {
          ondismiss: () => {
            setIsProcessing(false);
            setSelectedPlan(null);
          }
        },
        prefill: {
          name: user.fullName,
          email: user.email,
        },
        theme: { color: '#9d4300' }
      };

      const paymentObject = new (window as any).Razorpay(options);
      paymentObject.open();

    } catch (err: any) {
      alert(err.message || 'Payment initiation failed.');
      setIsProcessing(false);
      setSelectedPlan(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#fff8f6] py-12 px-4 sm:px-6 lg:px-8 font-sans">
      <div className="max-w-4xl mx-auto space-y-12">
        
        <div className="text-center space-y-4">
          <motion.h1 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-4xl md:text-5xl font-extrabold text-[#251913] tracking-tight"
          >
            Upgrade your GoRentls Experience
          </motion.h1>
          <motion.p 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="text-lg text-gray-600 max-w-2xl mx-auto"
          >
            Choose the perfect plan to unlock premium features, lower fees, and get priority support.
          </motion.p>
        </div>

        <div className="grid md:grid-cols-2 gap-8">
          
          {/* Renter Premium Card */}
          <motion.div 
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.2 }}
            className="bg-white rounded-3xl p-8 flex flex-col relative overflow-hidden"
            style={{
              boxShadow: '0px 12px 32px rgba(37,25,19,0.06)'
            }}
          >
            <div className="mb-6">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-medium bg-amber-100 text-amber-800">
                <Star size={14} className="fill-amber-800" /> For Renters
              </span>
              <h2 className="text-3xl font-bold text-[#251913] mt-4">Premium</h2>
              <div className="mt-2 flex items-baseline gap-1">
                <span className="text-4xl font-extrabold text-[#251913]">₹399</span>
                <span className="text-gray-500 font-medium">/month</span>
              </div>
            </div>

            <ul className="space-y-4 mb-8 flex-1">
              {[
                'Zero security deposit on eligible items',
                '2x Trust Score multiplier',
                'Priority chat support (24/7)',
                'Early access to new listings'
              ].map((feature, i) => (
                <li key={i} className="flex items-start gap-3">
                  <div className="mt-1 bg-green-100 p-1 rounded-full shrink-0">
                    <Check size={12} className="text-green-700" strokeWidth={3} />
                  </div>
                  <span className="text-gray-700">{feature}</span>
                </li>
              ))}
            </ul>

            <button
              onClick={() => handleSubscribe('RENTER_PREMIUM')}
              disabled={isProcessing}
              className={`w-full py-4 rounded-xl font-bold text-lg transition-all duration-300
                ${isProcessing && selectedPlan === 'RENTER_PREMIUM' 
                  ? 'bg-gray-200 text-gray-500 cursor-not-allowed' 
                  : 'bg-[#9d4300] hover:bg-[#7a3400] text-white hover:shadow-lg'}`}
            >
              {isProcessing && selectedPlan === 'RENTER_PREMIUM' ? 'Processing...' : 'Subscribe Premium'}
            </button>
          </motion.div>

          {/* Owner Pro Card */}
          <motion.div 
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.3 }}
            className="bg-gradient-to-b from-[#251913] to-[#1a110d] rounded-3xl p-8 flex flex-col relative overflow-hidden text-white"
            style={{
              boxShadow: '0px 20px 40px rgba(37,25,19,0.15)'
            }}
          >
            <div className="absolute top-0 right-0 p-6">
              <Zap size={32} className="text-amber-400 opacity-20" />
            </div>

            <div className="mb-6 relative z-10">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-medium bg-[#3a2a22] text-[#e0c6ba]">
                <Shield size={14} /> For Owners
              </span>
              <h2 className="text-3xl font-bold mt-4">Pro</h2>
              <div className="mt-2 flex items-baseline gap-1">
                <span className="text-4xl font-extrabold">₹799</span>
                <span className="text-gray-400 font-medium">/month</span>
              </div>
            </div>

            <ul className="space-y-4 mb-8 flex-1 relative z-10">
              {[
                'Reduced platform fee (2% instead of 5%)',
                'Featured listing status in search',
                'Advanced analytics & revenue tracking',
                'Custom store URL'
              ].map((feature, i) => (
                <li key={i} className="flex items-start gap-3">
                  <div className="mt-1 bg-amber-500/20 p-1 rounded-full shrink-0">
                    <Check size={12} className="text-amber-400" strokeWidth={3} />
                  </div>
                  <span className="text-gray-300">{feature}</span>
                </li>
              ))}
            </ul>

            <button
              onClick={() => handleSubscribe('OWNER_PRO')}
              disabled={isProcessing}
              className={`w-full py-4 rounded-xl font-bold text-lg transition-all duration-300 relative z-10
                ${isProcessing && selectedPlan === 'OWNER_PRO' 
                  ? 'bg-[#3a2a22] text-gray-400 cursor-not-allowed' 
                  : 'bg-white text-[#251913] hover:bg-gray-100 hover:shadow-[0_0_20px_rgba(255,255,255,0.3)]'}`}
            >
              {isProcessing && selectedPlan === 'OWNER_PRO' ? 'Processing...' : 'Upgrade to Pro'}
            </button>
          </motion.div>

        </div>
      </div>
    </div>
  );
}
