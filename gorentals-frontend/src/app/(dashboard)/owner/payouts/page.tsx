import React from 'react';
import { PageContainer } from '@/components/layout/PageContainer';
import { Typography } from '@/components/ui/Typography';
import { Landmark, ArrowRight, ShieldCheck, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import Link from 'next/link';

export const preferredRegion = 'bom1';
export const maxDuration = 15;

export default function PayoutsPage() {
  return (
    <PageContainer className="py-8 space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-normal">
      <div>
        <Typography variant="h1" className="text-slate-900 dark:text-white tracking-tight font-display font-black">
          Payouts
        </Typography>
        <p className="text-slate-500 dark:text-slate-400 mt-1 font-medium text-sm">
          Track your rental earnings, escrow status, and withdraw funds
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-surface-lowest dark:bg-surface-subtle p-6 rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
          <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-xl mb-4">
            <Wallet className="w-5 h-5" />
          </div>
          <Typography variant="body-xs" className="font-bold text-slate-400 uppercase tracking-widest">Available Balance</Typography>
          <Typography variant="h2" className="text-2xl font-black text-slate-900 dark:text-white mt-1">₹0.00</Typography>
        </div>

        <div className="bg-surface-lowest dark:bg-surface-subtle p-6 rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
          <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center text-xl mb-4">
            <Landmark className="w-5 h-5" />
          </div>
          <Typography variant="body-xs" className="font-bold text-slate-400 uppercase tracking-widest">Escrow Held</Typography>
          <Typography variant="h2" className="text-2xl font-black text-slate-900 dark:text-white mt-1">₹0.00</Typography>
        </div>

        <div className="bg-surface-lowest dark:bg-surface-subtle p-6 rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
          <div className="w-10 h-10 rounded-2xl bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 flex items-center justify-center text-xl mb-4">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <Typography variant="body-xs" className="font-bold text-slate-400 uppercase tracking-widest">RazorpayX Status</Typography>
          <Typography variant="h2" className="text-2xl font-black text-slate-900 dark:text-white mt-1">Unlinked</Typography>
        </div>
      </div>

      <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50 dark:border-slate-800 p-8 shadow-[0_4px_25px_rgba(11,28,48,0.03)] text-center max-w-2xl mx-auto space-y-6 py-12">
        <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-950/20 text-[#4f46e5] flex items-center justify-center text-3xl mx-auto border border-indigo-100 dark:border-indigo-950/50">
          💸
        </div>
        <div className="space-y-2">
          <Typography variant="h3" className="font-black text-slate-900 dark:text-white">
            Payout Dashboard Coming Soon
          </Typography>
          <Typography variant="body-sm" className="text-slate-500 dark:text-slate-400">
            Your rental earnings are automatically tracked and held securely in escrow. Bank linking and direct manual withdrawals via RazorpayX will be enabled shortly.
          </Typography>
        </div>
        <Button asChild variant="outline" className="rounded-full font-bold">
          <Link href="/owner">
            Return to Command Center <ArrowRight className="w-4 h-4 ml-1.5" />
          </Link>
        </Button>
      </div>
    </PageContainer>
  );
}
