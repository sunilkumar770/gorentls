import React from 'react';
import { getCurrentUserFull } from '@/lib/auth';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { PageContainer } from '@/components/layout/PageContainer';
import { Typography } from '@/components/ui/Typography';
import { getSupabaseServerClientCached } from '@/lib/supabase';
import { ShieldAlert, IndianRupee, Clock, CheckCircle2, AlertTriangle, ArrowLeft } from 'lucide-react';

interface DbPayout {
  id: string;
  booking_id: string;
  status: string;
  gross_amount: number;
  tds_amount: number;
  net_amount: number;
  scheduled_at: string;
  executed_at: string | null;
  failure_reason: string | null;
  created_at: string;
  bookings: {
    id: string;
    listings: {
      title: string;
    } | null;
  } | null;
}

export const dynamic = 'force-dynamic';

export default async function OwnerPayoutsPage() {
  const user = await getCurrentUserFull();

  if (!user) redirect('/login?clear=true&from=/owner/payouts');
  if (user.role !== 'OWNER' && user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
    redirect('/dashboard');
  }

  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value ?? '';
  const supabase = getSupabaseServerClientCached(token);

  let payouts: DbPayout[] = [];
  try {
    const { data, error } = await supabase
      .from('payouts')
      .select(`
        id,
        booking_id,
        status,
        gross_amount,
        tds_amount,
        net_amount,
        scheduled_at,
        executed_at,
        failure_reason,
        created_at,
        bookings (
          id,
          listings (
            title
          )
        )
      `)
      .eq('owner_id', user.id)
      .order('created_at', { ascending: false });

    if (error) throw error;
    payouts = (data || []).map((p: any) => ({
      id: p.id,
      booking_id: p.booking_id,
      status: p.status,
      gross_amount: Number(p.gross_amount),
      tds_amount: Number(p.tds_amount),
      net_amount: Number(p.net_amount),
      scheduled_at: p.scheduled_at,
      executed_at: p.executed_at,
      failure_reason: p.failure_reason,
      created_at: p.created_at,
      bookings: p.bookings ? {
        id: p.bookings.id,
        listings: p.bookings.listings ? {
          title: p.bookings.listings.title
        } : null
      } : null
    }));
  } catch (err) {
    console.error('[OwnerPayouts] Failed to fetch payouts:', err);
  }

  // Calculate metrics
  const totalPaidOut = payouts
    .filter(p => p.status === 'SUCCESS')
    .reduce((sum, p) => sum + p.net_amount, 0);

  const pendingPayouts = payouts
    .filter(p => ['PENDING', 'PROCESSING'].includes(p.status))
    .reduce((sum, p) => sum + p.net_amount, 0);

  const totalTdsDeducted = payouts
    .filter(p => ['SUCCESS', 'PROCESSING', 'PENDING'].includes(p.status))
    .reduce((sum, p) => sum + p.tds_amount, 0);

  const formatDate = (isoString: string) => {
    return new Date(isoString).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'SUCCESS':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/20 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-900/30">
            <CheckCircle2 className="w-3 h-3" /> Paid
          </span>
        );
      case 'PROCESSING':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/20 dark:text-blue-400 border border-blue-100 dark:border-blue-900/30 animate-pulse">
            <Clock className="w-3 h-3" /> In Flight
          </span>
        );
      case 'PENDING':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 dark:bg-amber-950/20 dark:text-amber-400 border border-amber-100 dark:border-amber-900/30">
            <Clock className="w-3 h-3" /> Scheduled
          </span>
        );
      case 'FAILED':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 dark:bg-rose-950/20 dark:text-rose-400 border border-rose-100 dark:border-rose-900/30">
            <AlertTriangle className="w-3 h-3" /> Failed
          </span>
        );
    }
  };

  return (
    <PageContainer className="py-8 space-y-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <Link href="/owner" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-primary hover:underline mb-2">
            <ArrowLeft className="w-4 h-4" /> Overview
          </Link>
          <Typography variant="h2" className="text-foreground tracking-tight font-black">
            Payout Dashboard
          </Typography>
          <p className="text-sm text-text-secondary mt-1">
            Monitor your net hosting earnings, pending transfers, and tax details.
          </p>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-surface-lowest dark:bg-surface-subtle p-6 rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 shadow-sm flex items-center gap-5">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-xl shrink-0">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <Typography variant="body-xs" className="font-bold text-text-tertiary uppercase tracking-wider">Total Paid Out</Typography>
            <Typography variant="h3" className="text-2xl font-black text-text-primary dark:text-white mt-1">
              ₹{totalPaidOut.toLocaleString('en-IN')}
            </Typography>
          </div>
        </div>

        <div className="bg-surface-lowest dark:bg-surface-subtle p-6 rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 shadow-sm flex items-center gap-5">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xl shrink-0">
            <Clock className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <Typography variant="body-xs" className="font-bold text-text-tertiary uppercase tracking-wider">Pending/Scheduled</Typography>
            <Typography variant="h3" className="text-2xl font-black text-text-primary dark:text-white mt-1">
              ₹{pendingPayouts.toLocaleString('en-IN')}
            </Typography>
          </div>
        </div>

        <div className="bg-surface-lowest dark:bg-surface-subtle p-6 rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 shadow-sm flex items-center gap-5">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center text-xl shrink-0">
            <IndianRupee className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-1">
              <Typography variant="body-xs" className="font-bold text-text-tertiary uppercase tracking-wider">TDS Deducted</Typography>
              <span className="text-[9px] bg-slate-100 dark:bg-slate-800 text-slate-500 font-extrabold px-1 rounded">1% Sec 194S</span>
            </div>
            <Typography variant="h3" className="text-2xl font-black text-text-primary dark:text-white mt-1">
              ₹{totalTdsDeducted.toLocaleString('en-IN')}
            </Typography>
          </div>
        </div>
      </div>

      {/* Compliance / TDS Note */}
      <div className="bg-surface-lowest dark:bg-surface-subtle p-5 rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 shadow-sm flex items-start gap-4">
        <ShieldAlert className="w-5 h-5 text-[#4f46e5] shrink-0 mt-0.5" />
        <div className="text-xs text-text-secondary leading-relaxed font-semibold">
          <strong>Tax Compliance Notice (Section 194S):</strong> Under Indian Income Tax regulations, GoRentls automatically deducts Tax Deducted at Source (TDS) at 1% for standard gear bookings. A summary is reported quarterly in Form 26AS. Ensure your PAN is registered in your KYC profile to avoid higher deduction rates.
        </div>
      </div>

      {/* Payout History Section */}
      <div className="space-y-4">
        <Typography variant="h4" className="text-text-primary">
          Payout History
        </Typography>

        {payouts.length === 0 ? (
          <div className="bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/50 dark:border-slate-800/80 rounded-3xl p-12 text-center flex flex-col items-center justify-center gap-4">
            <div className="text-4xl">💰</div>
            <Typography variant="h4" className="text-text-primary">No payouts yet</Typography>
            <p className="text-sm text-text-secondary max-w-sm leading-relaxed">
              When your listed gear is rented, payouts are scheduled and auto-transferred to your bank account after renter pickup verification.
            </p>
          </div>
        ) : (
          <div className="bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/50 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border-subtle bg-slate-50 dark:bg-slate-900/50 text-xs font-bold text-text-tertiary uppercase tracking-wider">
                    <th className="p-4">Gear / Booking</th>
                    <th className="p-4">Gross Amt</th>
                    <th className="p-4">TDS (1%)</th>
                    <th className="p-4">Net Payout</th>
                    <th className="p-4">Scheduled / Paid</th>
                    <th className="p-4 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle/40">
                  {payouts.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/10 transition-colors">
                      <td className="p-4">
                        <div>
                          <Link href={`/owner/bookings`} className="font-semibold text-text-primary hover:text-brand-primary transition-colors block">
                            {p.bookings?.listings?.title || 'Gear Booking'}
                          </Link>
                          <span className="text-[10px] text-text-faint font-mono mt-0.5 block">ID: {p.id.slice(0, 8)}...</span>
                        </div>
                      </td>
                      <td className="p-4 font-medium text-text-secondary">
                        ₹{p.gross_amount.toLocaleString('en-IN')}
                      </td>
                      <td className="p-4 text-text-tertiary">
                        ₹{p.tds_amount.toLocaleString('en-IN')}
                      </td>
                      <td className="p-4 font-bold text-text-primary">
                        ₹{p.net_amount.toLocaleString('en-IN')}
                      </td>
                      <td className="p-4">
                        <div className="text-text-secondary">
                          {p.executed_at ? formatDate(p.executed_at) : formatDate(p.scheduled_at)}
                        </div>
                        <span className="text-[10px] text-text-faint block mt-0.5">
                          {p.executed_at ? 'Transferred' : 'Release Scheduled'}
                        </span>
                      </td>
                      <td className="p-4">
                        <div className="flex flex-col items-center justify-center gap-1">
                          {getStatusBadge(p.status)}
                          {p.failure_reason && (
                            <span className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold max-w-[150px] text-center truncate" title={p.failure_reason}>
                              {p.failure_reason}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </PageContainer>
  );
}
