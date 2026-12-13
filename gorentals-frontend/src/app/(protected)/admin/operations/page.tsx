// src/app/(protected)/admin/operations/page.tsx
'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  ShieldAlert, Activity, DollarSign, AlertCircle, CheckCircle2,
  Clock, ArrowLeft, RefreshCw, AlertTriangle, PlayCircle
} from 'lucide-react';
import { getAdminOperationsMetrics } from '@/app/actions/admin';
import { triggerReconciliationAction } from '@/app/actions/reconciliation';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import toast from 'react-hot-toast';

interface Metrics {
  financials: {
    paymentsCapturedCount: number;
    paymentsCapturedSum: number;
    refundsProcessedCount: number;
    refundsProcessedSum: number;
    payoutsExecutedCount: number;
    payoutsExecutedSum: number;
    ledgerImbalanceCount: number;
  };
  queues: {
    pendingRefundsCount: number;
    pendingRefundsOldest: string;
    pendingPayoutsCount: number;
    pendingPayoutsOldest: string;
    openDisputesCount: number;
    openDisputesOldest: string;
  };
  reconciliation: {
    unresolvedMismatchesCount: number;
    lastReconRunTimestamp: string;
  };
  alerts: Array<{
    id: string;
    booking_id: string;
    amount: number;
    reason: string;
    timestamp: string;
    type: 'PAYOUT' | 'REFUND' | 'RECONCILIATION';
  }>;
}

export default function AdminOperationsPage() {
  const { user, isLoading: authLoading, isAdmin } = useAuth();
  const router = useRouter();
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reconTriggering, setReconTriggering] = useState(false);
  const [reconSuccessMsg, setReconSuccessMsg] = useState<string | null>(null);

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getAdminOperationsMetrics();
      setMetrics(data as unknown as Metrics);
    } catch (err: any) {
      console.error('Failed to load operations metrics:', err);
      setError(err.message || 'Failed to fetch operations metrics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && (!user || !isAdmin)) {
      router.replace('/admin/login?from=/admin/operations');
    }
  }, [authLoading, user, isAdmin, router]);

  useEffect(() => {
    if (isAdmin) {
      loadMetrics();
    }
  }, [isAdmin, loadMetrics]);

  const handleManualRecon = async () => {
    setReconTriggering(true);
    setReconSuccessMsg(null);
    try {
      const res = await triggerReconciliationAction();
      if (res.error) {
        toast.error(`Error triggering reconciliation: ${res.error}`);
      } else {
        setReconSuccessMsg('Reconciliation run completed successfully!');
        await loadMetrics();
      }
    } catch (err: any) {
      toast.error(`Failed to trigger reconciliation: ${err.message || err}`);
    } finally {
      setReconTriggering(false);
    }
  };

  if (authLoading || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0d0f12] text-white">
        <div className="flex flex-col items-center gap-3">
          <RefreshCw className="h-10 w-10 animate-spin text-[#4f46e5]" />
          <p className="text-sm font-medium text-gray-400">Loading operations dashboard...</p>
        </div>
      </div>
    );
  }

  if (error || !metrics) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0d0f12] text-white">
        <div className="rounded-xl border border-red-900 bg-red-950/20 p-6 text-center max-w-md">
          <AlertCircle className="mx-auto h-12 w-12 text-red-500 mb-3" />
          <h2 className="text-lg font-semibold mb-2">Error Loading Dashboard</h2>
          <p className="text-sm text-gray-400 mb-4">{error || 'An unexpected error occurred.'}</p>
          <button
            onClick={loadMetrics}
            className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-600 transition"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#090b0d] text-gray-100 p-6 font-sans">
      <div className="max-w-7xl mx-auto space-y-8">
        
        {/* Header Block */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-gray-800">
          <div className="flex items-center gap-4">
            <button
              onClick={() => router.push('/admin')}
              className="p-2 rounded-lg bg-gray-900 hover:bg-gray-850 border border-gray-800 transition"
            >
              <ArrowLeft className="h-5 w-5 text-gray-400" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-indigo-500/10 px-2 py-1 text-xs font-medium text-indigo-400 ring-1 ring-inset ring-indigo-500/20">
                  Operations Console
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2 py-1 text-xs font-medium text-emerald-400 ring-1 ring-inset ring-emerald-500/20">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  Live Serverless Stack
                </span>
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-white mt-1">Platform Operations Dashboard</h1>
            </div>
          </div>

          <button
            onClick={loadMetrics}
            className="flex items-center gap-2 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-850 px-4 py-2 text-sm font-medium transition text-white"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh Metrics
          </button>
        </div>

        {/* Section 1 — Today's Financial Summary */}
        <div>
          <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
            <DollarSign className="h-5 w-5 text-indigo-400" />
            Today&apos;s Financial Summary
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            
            <div className="rounded-xl border border-gray-850 bg-gray-900/50 p-5 backdrop-blur-sm">
              <span className="text-xs font-medium text-gray-400 block mb-1">Payments Captured</span>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold text-white">₹{metrics.financials.paymentsCapturedSum.toLocaleString('en-IN')}</span>
                <span className="text-xs text-gray-500">({metrics.financials.paymentsCapturedCount} tx)</span>
              </div>
              <div className="h-1 w-full bg-gray-800 rounded-full mt-3 overflow-hidden">
                <div className="h-full bg-emerald-500" style={{ width: '100%' }}></div>
              </div>
            </div>

            <div className="rounded-xl border border-gray-850 bg-gray-900/50 p-5 backdrop-blur-sm">
              <span className="text-xs font-medium text-gray-400 block mb-1">Refunds Processed</span>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold text-white">₹{metrics.financials.refundsProcessedSum.toLocaleString('en-IN')}</span>
                <span className="text-xs text-gray-500">({metrics.financials.refundsProcessedCount} tx)</span>
              </div>
              <div className="h-1 w-full bg-gray-800 rounded-full mt-3 overflow-hidden">
                <div className="h-full bg-orange-500" style={{ width: '100%' }}></div>
              </div>
            </div>

            <div className="rounded-xl border border-gray-850 bg-gray-900/50 p-5 backdrop-blur-sm">
              <span className="text-xs font-medium text-gray-400 block mb-1">Payouts Executed</span>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold text-white">₹{metrics.financials.payoutsExecutedSum.toLocaleString('en-IN')}</span>
                <span className="text-xs text-gray-500">({metrics.financials.payoutsExecutedCount} tx)</span>
              </div>
              <div className="h-1 w-full bg-gray-800 rounded-full mt-3 overflow-hidden">
                <div className="h-full bg-indigo-500" style={{ width: '100%' }}></div>
              </div>
            </div>

            <div className={`rounded-xl border p-5 backdrop-blur-sm ${metrics.financials.ledgerImbalanceCount > 0 ? 'border-red-900/50 bg-red-950/10' : 'border-gray-850 bg-gray-900/50'}`}>
              <span className="text-xs font-medium text-gray-400 block mb-1">Ledger Imbalance Alert</span>
              <div className="flex items-center gap-2">
                {metrics.financials.ledgerImbalanceCount > 0 ? (
                  <>
                    <span className="text-2xl font-semibold text-red-500">{metrics.financials.ledgerImbalanceCount}</span>
                    <AlertTriangle className="h-5 w-5 text-red-500 animate-bounce" />
                  </>
                ) : (
                  <>
                    <span className="text-2xl font-semibold text-emerald-500">0</span>
                    <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                  </>
                )}
              </div>
              <span className="text-[10px] text-gray-500 block mt-2">Nightly balanced ledger constraints check status</span>
            </div>

          </div>
        </div>

        {/* Section 2 & 3 — Queue Health and Reconciliation Portal */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          
          {/* Queue Health */}
          <div className="rounded-xl border border-gray-850 bg-gray-900/40 p-6 space-y-6">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <Activity className="h-5 w-5 text-orange-400" />
              Queue Health & Oldest Ages
            </h2>

            <div className="space-y-4">
              <div className="flex items-center justify-between p-3 rounded-lg bg-gray-950 border border-gray-850">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-md bg-orange-500/10 text-orange-400">
                    <RefreshCw className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="text-sm font-medium text-white block">Refund Outbox Queue</span>
                    <span className="text-[10px] text-gray-500">Pending retry / backoff</span>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-lg font-semibold text-white block">{metrics.queues.pendingRefundsCount}</span>
                  <span className="text-[10px] text-gray-500">Oldest: {metrics.queues.pendingRefundsOldest}</span>
                </div>
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg bg-gray-950 border border-gray-850">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-md bg-indigo-500/10 text-indigo-400">
                    <Clock className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="text-sm font-medium text-white block">Payout Queue</span>
                    <span className="text-[10px] text-gray-500">Pending RazorpayX transfers</span>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-lg font-semibold text-white block">{metrics.queues.pendingPayoutsCount}</span>
                  <span className="text-[10px] text-gray-500">Oldest: {metrics.queues.pendingPayoutsOldest}</span>
                </div>
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg bg-gray-950 border border-gray-850">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-md bg-red-500/10 text-red-400">
                    <ShieldAlert className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="text-sm font-medium text-white block">Open Disputes</span>
                    <span className="text-[10px] text-gray-500">Requiring administrative review</span>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-lg font-semibold text-white block">{metrics.queues.openDisputesCount}</span>
                  <span className="text-[10px] text-gray-500">Oldest: {metrics.queues.openDisputesOldest}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Reconciliation Trigger */}
          <div className="rounded-xl border border-gray-850 bg-gray-900/40 p-6 flex flex-col justify-between">
            <div>
              <h2 className="text-lg font-semibold text-white flex items-center gap-2 mb-4">
                <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                Gateway Reconciliation
              </h2>

              <div className="space-y-4">
                <div className="p-4 rounded-lg bg-gray-950 border border-gray-850">
                  <span className="text-xs text-gray-500 block mb-1">Unresolved Mismatches (Alerts)</span>
                  <div className="flex items-baseline gap-2">
                    <span className={`text-3xl font-semibold ${metrics.reconciliation.unresolvedMismatchesCount > 0 ? 'text-red-500' : 'text-emerald-500'}`}>
                      {metrics.reconciliation.unresolvedMismatchesCount}
                    </span>
                    <span className="text-xs text-gray-400">issues pending resolution</span>
                  </div>
                </div>

                <div className="flex justify-between text-sm text-gray-400">
                  <span>Last Automated Run:</span>
                  <span className="font-medium text-white">
                    {metrics.reconciliation.lastReconRunTimestamp !== 'Never'
                      ? new Date(metrics.reconciliation.lastReconRunTimestamp).toLocaleString('en-IN')
                      : 'Never'}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-6 space-y-2">
              {reconSuccessMsg && (
                <p className="text-xs text-emerald-400 font-medium mb-2">{reconSuccessMsg}</p>
              )}
              <button
                onClick={handleManualRecon}
                disabled={reconTriggering}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-800 disabled:text-gray-500 px-4 py-3 text-sm font-semibold text-white transition"
              >
                {reconTriggering ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    Running Reconciliation...
                  </>
                ) : (
                  <>
                    <PlayCircle className="h-4 w-4" />
                    Run Manual Reconciliation Job
                  </>
                )}
              </button>
            </div>
          </div>

        </div>

        {/* Section 4 — Recent Operational Alerts (Live Failures Feed) */}
        <div className="rounded-xl border border-gray-850 bg-gray-900/40 p-6">
          <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-red-400" />
            Live Operational Alerts Feed (Failures & Mismatches)
          </h2>

          <div className="overflow-x-auto">
            {metrics.alerts.length === 0 ? (
              <div className="text-center py-8 text-gray-500 border border-dashed border-gray-800 rounded-lg">
                <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500/50 mb-2" />
                <p className="text-sm">Zero critical alerts or mismatches recorded in the system.</p>
              </div>
            ) : (
              <table className="min-w-full divide-y divide-gray-800">
                <thead>
                  <tr className="text-left text-xs font-semibold text-gray-400">
                    <th className="pb-3">Type</th>
                    <th className="pb-3">Booking/Reference ID</th>
                    <th className="pb-3">Impact Value</th>
                    <th className="pb-3">Failure Reason / Mismatch Details</th>
                    <th className="pb-3">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-850 text-sm">
                  {metrics.alerts.map((alert) => (
                    <tr key={alert.id} className="hover:bg-gray-850/20 transition">
                      <td className="py-3">
                        <span className={`inline-flex items-center rounded-md px-2 py-1 text-xs font-medium ring-1 ring-inset ${
                          alert.type === 'PAYOUT'
                            ? 'bg-indigo-500/10 text-indigo-400 ring-indigo-500/20'
                            : alert.type === 'REFUND'
                              ? 'bg-orange-500/10 text-orange-400 ring-orange-500/20'
                              : 'bg-red-500/10 text-red-400 ring-red-500/20'
                        }`}>
                          {alert.type}
                        </span>
                      </td>
                      <td className="py-3 font-mono text-xs text-gray-300">
                        {alert.booking_id || 'N/A'}
                      </td>
                      <td className="py-3 font-medium text-white">
                        ₹{alert.amount.toFixed(2)}
                      </td>
                      <td className="py-3 text-gray-400 max-w-md truncate" title={alert.reason}>
                        {alert.reason}
                      </td>
                      <td className="py-3 text-xs text-gray-500">
                        {new Date(alert.timestamp).toLocaleString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
