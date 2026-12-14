'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { PageContainer } from '@/components/layout/PageContainer';
import { Typography } from '@/components/ui/Typography';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Landmark, ArrowRight, ShieldCheck, Wallet, Loader2, ExternalLink, CheckCircle2, AlertCircle, X } from 'lucide-react';
import Link from 'next/link';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import { toast } from 'react-hot-toast';
import { getSwrCache, setSwrCache, invalidateSwrCache } from '@/lib/swrCache';

interface PayoutAccount {
  id: string;
  owner_id: string;
  fund_account_id: string | null;
  bank_account_number_masked: string | null;
  ifsc: string | null;
  status: string;
  created_at: string;
}

interface UpiPayoutMethod {
  id?: string;
  upi_id: string;
  holder_name?: string | null;
  verified_at?: string | null;
  razorpay_fund_account_id?: string | null;
}

export default function PayoutsPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [payoutAccount, setPayoutAccount] = useState<PayoutAccount | null>(null);
  const [upiMethod, setUpiMethod] = useState<UpiPayoutMethod | null>(null);
  const [upiInput, setUpiInput] = useState('');
  const [savingUpi, setSavingUpi] = useState(false);
  const [ledgerBalance, setLedgerBalance] = useState<number>(0);
  const [escrowHeld, setEscrowHeld] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [linking, setLinking] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [accountHolderName, setAccountHolderName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    const ownerId = user.id;
    const cacheKey = `owner-payouts:${ownerId}`;

    async function loadPayoutData(isSilent: boolean) {
      if (!isSilent) setLoading(true);
      try {
        // Fetch bank payout account and UPI payout method in parallel
        const [{ data: account, error: accountErr }, { data: upiRow, error: upiErr }] = await Promise.all([
          supabase
            .from('owner_payout_accounts')
            .select('id, owner_id, fund_account_id, bank_account_number_masked, ifsc, status, created_at')
            .eq('owner_id', ownerId)
            .maybeSingle(),
          supabase
            .from('payout_methods')
            .select('id, upi_id, holder_name, verified_at, razorpay_fund_account_id')
            .eq('user_id', ownerId)
            .maybeSingle(),
        ]);

        if (cancelled) return;
        if (accountErr || upiErr) {
          toast.error('Failed to load payout configuration details.');
        }
        const typedAccount = (account as PayoutAccount | null) || null;
        const typedUpi = (upiRow as UpiPayoutMethod | null) || null;
        setPayoutAccount(typedAccount);
        setUpiMethod(typedUpi);
        if (typedUpi?.upi_id) {
          setUpiInput(typedUpi.upi_id);
        }

        // Fetch owner's listing IDs to query bookings correctly
        const { data: listings } = await supabase
          .from('listings')
          .select('id')
          .eq('owner_id', ownerId);

        const listingIds = (listings || []).map((l: any) => l.id);

        let totalEarned = 0;
        let totalEscrow = 0;

        if (listingIds.length > 0) {
          // Fetch ledger balances from completed & active bookings in parallel
          const [{ data: completedBookings }, { data: escrowBookings }] = await Promise.all([
            supabase
              .from('bookings')
              .select('total_amount, security_deposit')
              .in('listing_id', listingIds)
              .eq('status', 'COMPLETED'),
            supabase
              .from('bookings')
              .select('total_amount, security_deposit')
              .in('listing_id', listingIds)
              .in('status', ['CONFIRMED', 'IN_USE']),
          ]);

          totalEarned = (completedBookings || []).reduce(
            (sum, b) => sum + (Number(b.total_amount) || 0), 0
          );
          totalEscrow = (escrowBookings || []).reduce(
            (sum, b) => sum + (Number(b.total_amount) || 0) + (Number(b.security_deposit) || 0), 0
          );
        }

        if (cancelled) return;
        setLedgerBalance(totalEarned);
        setEscrowHeld(totalEscrow);
        setSwrCache(cacheKey, {
          payoutAccount: typedAccount,
          upiMethod: typedUpi,
          ledgerBalance: totalEarned,
          escrowHeld: totalEscrow,
        });
      } catch (err) {
        console.error('[Payouts] Failed to load data:', err);
      } finally {
        if (!cancelled && !isSilent) setLoading(false);
      }
    }

    const cached = getSwrCache<{ payoutAccount: PayoutAccount | null; upiMethod?: UpiPayoutMethod | null; ledgerBalance: number; escrowHeld: number }>(cacheKey);
    if (cached) {
      setPayoutAccount(cached.data.payoutAccount);
      if (cached.data.upiMethod !== undefined) {
        setUpiMethod(cached.data.upiMethod);
        if (cached.data.upiMethod?.upi_id) setUpiInput(cached.data.upiMethod.upi_id);
      }
      setLedgerBalance(cached.data.ledgerBalance);
      setEscrowHeld(cached.data.escrowHeld);
      setLoading(false);
      void loadPayoutData(true);
    } else {
      void loadPayoutData(false);
    }

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const handleSubmitBankDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id) return;
    if (!bankAccountNumber.trim() || !ifscCode.trim() || !accountHolderName.trim()) {
      toast.error('All bank account fields are required');
      return;
    }

    setLinking(true);
    try {
      const res = await fetch('/api/owner/setup-fund-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          account_holder_name: accountHolderName.trim(),
          bank_account_number: bankAccountNumber.trim(),
          ifsc_code: ifscCode.trim().toUpperCase(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to link bank account');
        return;
      }
      toast.success('Bank account linked successfully!');
      setShowModal(false);
      
      // Reload account data
      const { data: account, error: reloadErr } = await supabase
        .from('owner_payout_accounts')
        .select('id, owner_id, fund_account_id, bank_account_number_masked, ifsc, status, created_at')
        .eq('owner_id', user.id)
        .maybeSingle();
      if (reloadErr) {
        toast.error('Bank account linked, but failed to refresh bank account card.');
      } else {
        setPayoutAccount(account as any);
      }
      invalidateSwrCache(`owner-payouts:${user.id}`);
      router.refresh();
    } catch (err) {
      toast.error('Failed to connect to bank setup service');
    } finally {
      setLinking(false);
    }
  };

  const handleSaveUpi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id) return;
    const cleanUpi = upiInput.trim();
    if (!cleanUpi) {
      toast.error('Please enter a valid UPI ID');
      return;
    }
    setSavingUpi(true);
    try {
      const res = await fetch('/api/owner/payout-methods/upi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          upi_id: cleanUpi,
          holder_name: user.fullName || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to save UPI ID');
        return;
      }
      setUpiMethod({
        upi_id: data.upi_id,
        holder_name: data.holder_name,
        verified_at: data.verified_at,
        razorpay_fund_account_id: data.fund_account_id ?? null,
      });
      invalidateSwrCache(`owner-payouts:${user.id}`);
      router.refresh();
      if (data.verified === false) {
        toast(data.message || 'UPI ID saved, pending RazorpayX verification.');
      } else {
        toast.success('Primary UPI payout method saved!');
      }
    } catch {
      toast.error('Failed to update UPI payout method');
    } finally {
      setSavingUpi(false);
    }
  };

  const isBankLinked = Boolean(payoutAccount?.fund_account_id);
  const isUpiLinked = Boolean(upiMethod?.upi_id);
  const maskedAccount = payoutAccount?.bank_account_number_masked || null;

  return (
    <PageContainer className="min-h-dvh py-8 space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-normal">
      <div>
        <Typography variant="h1" className="text-text-primary tracking-tight font-display font-black">
          Payouts
        </Typography>
        <p className="text-text-secondary mt-1 font-medium text-sm">
          Track your rental earnings, active trip holdings, and RazorpayX bank settlement account
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-surface-lowest dark:bg-surface-subtle p-6 rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
          <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-xl mb-4">
            <Wallet className="w-5 h-5" />
          </div>
          <Typography variant="body-xs" className="font-bold text-text-muted uppercase tracking-widest">Available Balance</Typography>
          <Typography variant="h2" className="text-2xl font-black text-text-primary mt-1">
            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : `₹${ledgerBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
          </Typography>
        </div>

        <div className="bg-surface-lowest dark:bg-surface-subtle p-6 rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
          <div className="w-10 h-10 rounded-2xl bg-brand-50 dark:bg-brand-950/30 text-brand-primary dark:text-brand-400 flex items-center justify-center text-xl mb-4">
            <Landmark className="w-5 h-5" />
          </div>
          <Typography variant="body-xs" className="font-bold text-text-muted uppercase tracking-widest">Active Trip Holdings</Typography>
          <Typography variant="h2" className="text-2xl font-black text-text-primary mt-1">
            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : `₹${escrowHeld.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
          </Typography>
          <p className="text-xs text-text-muted mt-1">Confirmed &amp; active rentals</p>
        </div>

        <div className="bg-surface-lowest dark:bg-surface-subtle p-6 rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
          <div className="w-10 h-10 rounded-2xl bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 flex items-center justify-center text-xl mb-4">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <Typography variant="body-xs" className="font-bold text-text-muted uppercase tracking-widest">RazorpayX Status</Typography>
          <Typography variant="h2" className="text-2xl font-black text-text-primary mt-1">
            {loading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : isBankLinked ? (
              'Bank Linked'
            ) : isUpiLinked ? (
              upiMethod?.razorpay_fund_account_id ? 'UPI Active' : 'UPI Saved (Pending)'
            ) : (
              'Unlinked'
            )}
          </Typography>
        </div>
      </div>

      {/* Bank Account Status Card */}
      <Card className="p-6 md:p-8 rounded-3xl border border-border-subtle/50 space-y-4">
        {isBankLinked ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <Typography variant="h4" className="font-bold text-text-primary">Bank Account Linked</Typography>
                <p className="text-sm text-text-secondary">
                  {maskedAccount && <span>Account: <strong className="text-text-primary font-mono">{maskedAccount}</strong></span>}
                  {payoutAccount?.ifsc && <span className="ml-3">IFSC: <strong className="text-text-primary font-mono">{payoutAccount.ifsc}</strong></span>}
                </p>
                <p className="text-xs text-emerald-600 font-medium">Payouts will be auto-settled to this account</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowModal(true)}
                disabled={linking}
                className="rounded-full font-bold min-h-[44px]"
              >
                Update Bank Account
              </Button>
            </div>
          </div>
        ) : (
          <div className="text-center py-6 space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-brand-50 dark:bg-brand-950/20 text-brand-primary flex items-center justify-center text-3xl mx-auto border border-brand-100 dark:border-brand-950/50">
              <Landmark className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <Typography variant="h3" className="font-black text-text-primary">
                Link Your Bank Account
              </Typography>
              <Typography variant="body-sm" className="text-text-secondary max-w-md mx-auto">
                Connect your bank account via RazorpayX to receive automatic payouts when rentals are completed. Your KYC details will be used for verification.
              </Typography>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 justify-center items-center">
              <Button
                onClick={() => setShowModal(true)}
                disabled={linking}
                className="rounded-full font-bold px-8 min-h-[44px]"
              >
                <ExternalLink className="w-4 h-4 mr-2" /> Enter Bank Account Details
              </Button>
              <Button asChild variant="outline" className="rounded-full font-bold px-6 min-h-[44px]">
                <Link href="/dashboard/kyc">
                  Complete Verification Flow <ArrowRight className="w-4 h-4 ml-1.5" />
                </Link>
              </Button>
            </div>
            <p className="text-xs text-text-muted flex items-center justify-center gap-1">
              <AlertCircle className="w-3 h-3" /> Requires approved KYC verification
            </p>
          </div>
        )}
      </Card>

      {/* Primary UPI Payout Method Card */}
      <Card className="p-6 md:p-8 rounded-3xl border border-border-subtle/50 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Typography variant="h3" className="font-bold text-text-primary">
              Primary UPI Payout ID
            </Typography>
            <p className="text-xs sm:text-sm text-text-secondary mt-1">
              Manage your active UPI VPA for instant escrow payouts without repeating KYC verification.
            </p>
          </div>
          {upiMethod?.upi_id && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" /> Active UPI
            </span>
          )}
        </div>

        <form onSubmit={handleSaveUpi} className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
          <input
            type="text"
            value={upiInput}
            onChange={(e) => setUpiInput(e.target.value)}
            placeholder="e.g. yourstore@okaxis"
            aria-label="Primary UPI ID"
            className="flex-1 px-4 py-2.5 rounded-xl border border-border-subtle bg-surface-subtle text-text-primary text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary font-mono"
          />
          <Button
            type="submit"
            disabled={savingUpi}
            className="rounded-full font-bold min-h-[44px] px-6 shrink-0"
          >
            {savingUpi ? (
              <><Loader2 className="w-4 h-4 animate-spin mr-2" /> Saving UPI...</>
            ) : upiMethod?.upi_id ? (
              'Update UPI ID'
            ) : (
              'Save UPI ID'
            )}
          </Button>
        </form>
      </Card>

      {/* Bank Account Linking Modal */}
      {showModal && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-surface-lowest dark:bg-surface-default border border-border-subtle rounded-3xl p-6 md:p-8 max-w-md w-full shadow-2xl relative space-y-6">
            <button
              type="button"
              onClick={() => setShowModal(false)}
              aria-label="Close bank account modal"
              className="absolute top-4 right-4 text-text-muted hover:text-text-primary min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <Typography variant="h3" className="font-bold text-text-primary">
                Link Payout Bank Account
              </Typography>
              <p className="text-xs text-text-secondary mt-1">
                Account number will be masked and vaulted. Never stored in plaintext.
              </p>
            </div>

            <form onSubmit={handleSubmitBankDetails} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Account Holder Name
                </label>
                <input
                  type="text"
                  required
                  value={accountHolderName}
                  onChange={(e) => setAccountHolderName(e.target.value)}
                  placeholder="e.g. Ramesh Kumar"
                  className="w-full px-4 py-2.5 rounded-xl border border-border-subtle bg-surface-subtle text-text-primary text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Bank Account Number
                </label>
                <input
                  type="password"
                  required
                  value={bankAccountNumber}
                  onChange={(e) => setBankAccountNumber(e.target.value)}
                  placeholder="9-18 digits"
                  className="w-full px-4 py-2.5 rounded-xl border border-border-subtle bg-surface-subtle text-text-primary text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  IFSC Code
                </label>
                <input
                  type="text"
                  required
                  value={ifscCode}
                  onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                  placeholder="e.g. HDFC0001234"
                  maxLength={11}
                  className="w-full px-4 py-2.5 rounded-xl border border-border-subtle bg-surface-subtle text-text-primary text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary font-mono uppercase"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowModal(false)}
                  className="w-1/2 rounded-full font-bold min-h-[44px]"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={linking}
                  className="w-1/2 rounded-full font-bold min-h-[44px]"
                >
                  {linking ? (
                    <><Loader2 className="w-4 h-4 animate-spin mr-2" /> Saving...</>
                  ) : (
                    'Save Account'
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <Button asChild variant="outline" className="rounded-full font-bold min-h-[44px]">
        <Link href="/dashboard">
          Return to Command Center <ArrowRight className="w-4 h-4 ml-1.5" />
        </Link>
      </Button>
    </PageContainer>
  );
}
