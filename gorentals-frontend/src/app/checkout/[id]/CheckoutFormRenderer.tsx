'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatCurrency } from '@/lib/utils';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import { RazorpayCheckout } from '@/components/payment/RazorpayCheckout';
import { toast } from 'react-hot-toast';

interface Props {
  bookingData: any;
  listingData: any;
  paymentConfig: {
    isPaymentsEnabled: boolean;
    isSandboxMode: boolean;
    isProductionEnabled: boolean;
    modeLabel: string;
  };
}

export function CheckoutFormRenderer({ bookingData, listingData, paymentConfig }: Props) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const paymentKind = 'ADVANCE';

  return (
    <div className="space-y-8 animate-in fade-in duration-normal">
      <div className="bg-card rounded-[3rem] p-10 shadow-[0_32px_64px_rgba(0,0,0,0.06)] border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex justify-between items-center mb-8">
          <h3 className="text-2xl font-bold text-text tracking-tight dark:text-white">Summary</h3>
          {/* Centralized configuration mode indicator */}
          <span className={`text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full border ${
            paymentConfig.isPaymentsEnabled
              ? (paymentConfig.isProductionEnabled ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600' : 'bg-amber-500/10 border-amber-500/20 text-amber-600')
              : 'bg-indigo-500/10 border-indigo-500/20 text-indigo-600'
          }`}>
            {paymentConfig.modeLabel}
          </span>
        </div>
        
        <div className="space-y-6">
          <div className="flex justify-between text-muted-foreground font-bold text-sm uppercase tracking-wider">
            <span>Vehicle</span>
            <span className="text-foreground dark:text-white truncate max-w-[200px] text-right font-semibold">{listingData?.title || 'Unknown Vehicle'}</span>
          </div>
          <div className="flex justify-between text-muted-foreground font-bold text-sm uppercase tracking-wider">
            <span>Total Booking Amount</span>
            <span className="text-foreground dark:text-white text-base font-semibold">{formatCurrency(bookingData.total_amount || bookingData.totalAmount)}</span>
          </div>
          {(bookingData.advance_amount || bookingData.advanceAmount) && (
            <div className="flex justify-between text-muted-foreground font-bold text-sm uppercase tracking-wider">
              <span>Advance Due Today</span>
              <span className="text-indigo-600 dark:text-indigo-400 text-xl font-bold">{formatCurrency(bookingData.advance_amount || bookingData.advanceAmount)}</span>
            </div>
          )}
          
          <div className="pt-10 mt-6 border-t border-slate-100 dark:border-slate-800 flex flex-col items-center">
            <RazorpayCheckout
              bookingId={bookingData.id}
              paymentKind={paymentKind}
              amountToPay={Number(bookingData.advance_amount || bookingData.advanceAmount || bookingData.total_amount || bookingData.totalAmount)}
              paymentConfig={paymentConfig}
              onSuccess={() => {
                toast.success('Payment completed successfully!');
                router.push(`/payment/success?bookingId=${bookingData.id}`);
              }}
              onError={(err) => {
                setError(err);
                toast.error(err);
              }}
              className="w-full sm:w-auto min-w-[250px] h-16 rounded-2xl text-lg shadow-xl shadow-indigo-100 dark:shadow-none"
            />

            {error && (
              <div className="mt-6 w-full p-4 bg-red-50 dark:bg-red-950/20 border border-red-100 dark:border-red-900/30 rounded-xl flex items-start gap-3 text-red-700 dark:text-red-400 text-sm font-bold text-left animate-in fade-in">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="bg-indigo-50 dark:bg-indigo-950/20 rounded-[2.5rem] p-8 flex items-start gap-6 border border-indigo-100 dark:border-indigo-900/30">
        <div className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center flex-shrink-0 shadow-lg">
          <ShieldCheck className="w-6 h-6 text-white" />
        </div>
        <div>
          <h4 className="font-black text-lg text-indigo-900 dark:text-indigo-400 tracking-tight">Secure Payment</h4>
          <p className="text-sm text-indigo-800/80 dark:text-indigo-300/85 leading-relaxed mt-2 font-medium">
            Your payment is processed securely via Razorpay and held in escrow. 
            Funds are only released to the owner after you pick up and verify the vehicle.
          </p>
        </div>
      </div>
    </div>
  );
}
