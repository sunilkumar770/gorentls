'use client';

import React, { useState, useEffect } from 'react';
import { PageContainer } from '@/components/layout/PageContainer';
import { Typography } from '@/components/ui/Typography';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Landmark, ArrowRight, ShieldCheck, Wallet, Loader2, ExternalLink, CheckCircle2, AlertCircle } from 'lucide-react';
import Link from 'next/link';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import { toast } from 'react-hot-toast';

export const preferredRegion = 'bom1';
export const maxDuration = 15;

interface PayoutAccount {
  id: string;
  user_id: string;
  razorpayx_fund_account_id: string | null;
  bank_account_number: string | null;
  bank_ifsc: string | null;
  bank_beneficiary_name: string | null;
  status: string;
  created_at: string;
}

export default function PayoutsPage() {
  const { user } = useAuth();
  const [payoutAccount, setPayoutAccount] = useState<PayoutAccount | null>(null);
  const [ledgerBalance, setLedgerBalance] = useState<number>(0);
  const [escrowHeld, setEscrowHeld] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [linking, setLinking] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    
    async function loadPayoutData() {
      setLoading(true);
      try {
        // Fetch payout account
        const { data: account } = await supabase
          .from('owner_payout_accounts')
          .select('*')
          .eq('user_id', user!.id)
          .maybeSingle();
        
        setPayoutAccount(account);

        // Fetch ledger balances from completed bookings
        const { data: completedBookings } = await supabase
          .from('bookings')
          .select('total_amount, security_deposit')
          .eq('owner_id', user!.id)
          .eq('status', 'COMPLETED');

        const { data: escrowBookings } = await supabase
          .from('bookings')
          .select('total_amount, security_deposit')
          .eq('owner_id', user!.id)
          .in('status', ['CONFIRMED', 'IN_USE']);

        const totalEarned = (completedBookings || []).reduce(
          (sum, b) => sum + (Number(b.total_amount) || 0), 0
        );
        const totalEscrow = (escrowBookings || []).reduce(
          (sum, b) => sum + (Number(b.total_amount) || 0) + (Number(b.security_deposit) || 0), 0
        );

        setLedgerBalance(totalEarned);
        setEscrowHeld(totalEscrow);
      } catch (err) {
        console.error('[Payouts] Failed to load data:', err);
      } finally {
        setLoading(false);
      }
    }

    loadPayoutData();
  }, [user?.id]);

  const handleLinkBankAccount = async () => {
    if (!user?.id) return;
    setLinking(true);
    try {
      const res = await fetch('/api/owner/setup-fund-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to link bank account');
        return;
      }
      toast.success('Bank account linked successfully!');
      // Reload account data
      const { data: account } = await supabase
        .from('owner_payout_accounts')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();
      setPayoutAccount(account);
    } catch (err) {
      toast.error('Failed to connect to bank setup service');
    } finally {
      setLinking(false);
    }
  };

  const isLinked = payoutAccount?.razorpayx_fund_account_id;
  const maskedAccount = payoutAccount?.bank_account_number
    ? `••••${payoutAccount.bank_account_number.slice(-4)}`
    : null;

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
          <Typography variant="h2" className="text-2xl font-black text-slate-900 dark:text-white mt-1">
            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : `₹${ledgerBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
          </Typography>
        </div>

        <div className="bg-surface-lowest dark:bg-surface-subtle p-6 rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
          <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center text-xl mb-4">
            <Landmark className="w-5 h-5" />
          </div>
          <Typography variant="body-xs" className="font-bold text-slate-400 uppercase tracking-widest">Escrow Held</Typography>
          <Typography variant="h2" className="text-2xl font-black text-slate-900 dark:text-white mt-1">
            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : `₹${escrowHeld.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
          </Typography>
        </div>

        <div className="bg-surface-lowest dark:bg-surface-subtle p-6 rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
          <div className="w-10 h-10 rounded-2xl bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 flex items-center justify-center text-xl mb-4">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <Typography variant="body-xs" className="font-bold text-slate-400 uppercase tracking-widest">RazorpayX Status</Typography>
          <Typography variant="h2" className="text-2xl font-black text-slate-900 dark:text-white mt-1">
            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : isLinked ? 'Linked' : 'Unlinked'}
          </Typography>
        </div>
      </div>

      {/* Bank Account Status Card */}
      <Card className="p-6 md:p-8 rounded-3xl border border-border-subtle/50 space-y-4">
        {isLinked ? (
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <Typography variant="h4" className="font-bold text-slate-900 dark:text-white">Bank Account Linked</Typography>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {payoutAccount?.bank_beneficiary_name && <span className="font-medium text-slate-700 dark:text-slate-300">{payoutAccount.bank_beneficiary_name}</span>}
                {maskedAccount && <span className="ml-2">Account {maskedAccount}</span>}
                {payoutAccount?.bank_ifsc && <span className="ml-2">IFSC: {payoutAccount.bank_ifsc}</span>}
              </p>
              <p className="text-xs text-emerald-600 font-medium">Payouts will be auto-settled to this account</p>
            </div>
          </div>
        ) : (
          <div className="text-center py-6 space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-950/20 text-[#4f46e5] flex items-center justify-center text-3xl mx-auto border border-indigo-100 dark:border-indigo-950/50">
              <Landmark className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <Typography variant="h3" className="font-black text-slate-900 dark:text-white">
                Link Your Bank Account
              </Typography>
              <Typography variant="body-sm" className="text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Connect your bank account via RazorpayX to receive automatic payouts when rentals are completed. Your KYC details will be used for verification.
              </Typography>
            </div>
            <Button
              onClick={handleLinkBankAccount}
              disabled={linking}
              className="rounded-full font-bold px-8"
            >
              {linking ? (
                <><Loader2 className="w-4 h-4 animate-spin mr-2" /> Linking...</>
              ) : (
                <><ExternalLink className="w-4 h-4 mr-2" /> Link Bank Account via RazorpayX</>
              )}
            </Button>
            <p className="text-xs text-slate-400 flex items-center justify-center gap-1">
              <AlertCircle className="w-3 h-3" /> Requires completed KYC verification
            </p>
          </div>
        )}
      </Card>

      <Button asChild variant="outline" className="rounded-full font-bold">
        <Link href="/owner">
          Return to Command Center <ArrowRight className="w-4 h-4 ml-1.5" />
        </Link>
      </Button>
    </PageContainer>
  );
}
