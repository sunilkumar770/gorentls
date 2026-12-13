'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  triggerReconciliationAction,
  getReconciliationRunsAction,
  getReconciliationResultsPaginatedAction,
  resolveReconciliationResultAction
} from '@/app/actions/reconciliation';
import { Loader, TableWrap, Th, Td, Pagination } from './shared';
import { AlertCircle, CheckCircle, RefreshCw, ShieldAlert, Sparkles } from 'lucide-react';
import { useDebouncedRealtime } from '@/hooks/useDebouncedRealtime';
import toast from 'react-hot-toast';

interface ReconciliationRun {
  id: string;
  runDate: string;
  status: 'SUCCESS' | 'FAILED' | 'MISMATCH' | 'PROCESSING';
  totalRecordsProcessed: number;
  totalMismatches: number;
}

interface ReconciliationResult {
  id: string;
  entityType: 'PAYMENT' | 'PAYOUT' | 'REFUND';
  externalId: string;
  internalId: string;
  discrepancyType: 'MISSING_IN_DB' | 'MISSING_IN_GATEWAY' | 'AMOUNT_MISMATCH' | 'STATUS_MISMATCH';
  externalAmount: number;
  internalAmount: number;
  externalStatus: string;
  internalStatus: string;
  resolved: boolean;
  resolvedAt: string;
  notes: string;
  createdAt: string;
}

export default function ReconciliationTab() {
  const [runs, setRuns] = useState<ReconciliationRun[]>([]);
  const [results, setResults] = useState<ReconciliationResult[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [selectedRunDate, setSelectedRunDate] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [triggering, setTriggering] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolveNotes, setResolveNotes] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const runsData = await getReconciliationRunsAction();
      setRuns(runsData);

      const resPage = await getReconciliationResultsPaginatedAction(page, 20, selectedRunDate || undefined);
      setResults(resPage.content);
      setTotalPages(resPage.totalPages);
    } catch (e: any) {
      console.error('Failed to load reconciliation data:', e);
      toast.error(e?.message || 'Failed to load reconciliation data.');
    } finally {
      setLoading(false);
    }
  }, [page, selectedRunDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useDebouncedRealtime(
    'realtime:reconciliation_tab',
    [
      { table: 'reconciliation_runs' },
      { table: 'reconciliation_results' },
      { table: 'payment_reconciliation_issues' },
    ],
    loadData
  );

  const handleTriggerRun = async () => {
    setTriggering(true);
    try {
      const res = await triggerReconciliationAction();
      if (res.error) {
        toast.error(`Error triggering reconciliation: ${res.error}`);
      } else {
        await loadData();
      }
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'Failed to trigger reconciliation run.');
    } finally {
      setTriggering(false);
    }
  };

  const handleResolveResult = async (id: string) => {
    if (!resolveNotes.trim()) {
      toast.error('Please enter resolution notes.');
      return;
    }
    try {
      const res = await resolveReconciliationResultAction(id, resolveNotes);
      if (res.error) {
        toast.error(`Failed to resolve mismatch: ${res.error}`);
      } else {
        setResolvingId(null);
        setResolveNotes('');
        await loadData();
      }
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'Failed to resolve reconciliation mismatch.');
    }
  };

  const fmtDate = (d: string) =>
    d ? new Date(d).toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    }) : '—';

  if (loading && runs.length === 0) return <Loader label="reconciliation portal" />;

  return (
    <div className="space-y-8">
      {/* Overview / Header Actions */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-6 bg-gradient-to-br from-[#251913] to-[#3a261c] rounded-3xl text-white shadow-ambient gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#f97316]" />
            <h2 className="text-xl font-bold tracking-tight">Gateway Reconciliation Audit</h2>
          </div>
          <p className="text-xs text-[#e0c0b1]/80">
            Compare local payments and payouts ledger rows against Razorpay & RazorpayX systems.
          </p>
        </div>
        <button
          onClick={handleTriggerRun}
          disabled={triggering}
          className="flex items-center gap-2 px-6 py-3 rounded-2xl bg-[#f97316] hover:bg-[#ea6b0e] active:scale-95 disabled:opacity-50 text-xs font-bold uppercase tracking-wider transition-all"
        >
          {triggering ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : (
            <RefreshCw className="w-4 h-4" />
          )}
          Trigger Reconciliation Audit
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left Side: Reconciliation Runs */}
        <div className="lg:col-span-1 space-y-4">
          <h3 className="text-sm font-bold uppercase tracking-widest text-[#8c7164]">Audit Runs</h3>
          <div className="space-y-3">
            {runs.length === 0 ? (
              <div className="p-6 text-center bg-[#251913]/5 border border-[#e0c0b1]/20 rounded-2xl text-xs text-[#8c7164]">
                No runs recorded yet. Click above to trigger your first run.
              </div>
            ) : (
              runs.map((run) => {
                const isSelected = selectedRunId === run.id;
                return (
                  <div
                    key={run.id}
                    onClick={() => {
                      setPage(0);
                      setSelectedRunId(isSelected ? null : run.id);
                      setSelectedRunDate(isSelected ? null : run.runDate);
                    }}
                    className={`p-4 rounded-2xl border transition-all cursor-pointer hover:shadow-ambient ${
                      isSelected
                        ? 'border-[#f97316] bg-[#f97316]/5 shadow-sm'
                        : 'border-[#e0c0b1]/20 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#251913]">
                        {fmtDate(run.runDate)}
                      </span>
                      {run.status === 'SUCCESS' ? (
                        <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-teal-700 bg-teal-50 px-2 py-0.5 rounded-full">
                          <CheckCircle className="w-3 h-3" /> Balanced
                        </span>
                      ) : run.status === 'MISMATCH' ? (
                        <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full animate-pulse">
                          <AlertCircle className="w-3 h-3" /> Mismatch
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-red-600 bg-red-50 px-2 py-0.5 rounded-full">
                          <ShieldAlert className="w-3 h-3" /> Failed
                        </span>
                      )}
                    </div>
                    <div className="mt-3 flex items-center justify-between text-xs text-[#8c7164]">
                      <span>Processed: <strong>{run.totalRecordsProcessed}</strong></span>
                      {run.totalMismatches > 0 && (
                        <span className="text-red-500 font-bold">
                          Mismatches: {run.totalMismatches}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Side: Reconciliation Mismatch Results */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold uppercase tracking-widest text-[#8c7164]">
              {selectedRunId ? 'Mismatches for Selected Run' : 'All Discrepancy Findings'}
            </h3>
            {selectedRunId && (
              <button
                onClick={() => {
                  setPage(0);
                  setSelectedRunId(null);
                  setSelectedRunDate(null);
                }}
                className="text-xs font-bold text-[#f97316] hover:underline"
              >
                Clear Filter
              </button>
            )}
          </div>

          <TableWrap>
            <thead className="bg-[#251913]/[0.04]">
              <tr>
                <Th>Type</Th>
                <Th>Gateway ID</Th>
                <Th>Issue Type</Th>
                <Th>Amounts (Ext vs Int)</Th>
                <Th>Resolution</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#251913]/5">
              {results.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-[#8c7164] text-xs">
                    All clear! No financial mismatches found for this selection.
                  </td>
                </tr>
              ) : (
                results.map((res) => (
                  <React.Fragment key={res.id}>
                    <tr className="hover:bg-[#251913]/[0.01] transition-colors">
                      <Td>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#251913]/5 text-[#8c7164]">
                          {res.entityType}
                        </span>
                      </Td>
                      <Td>
                        <span className="text-xs font-mono text-[#251913] font-medium block truncate max-w-[120px]" title={res.externalId}>
                          {res.externalId || '—'}
                        </span>
                        {res.internalId && (
                          <span className="text-[10px] text-[#8c7164]/60 font-mono block">
                            Internal: {res.internalId.substring(0,8)}
                          </span>
                        )}
                      </Td>
                      <Td>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                          {res.discrepancyType}
                        </span>
                      </Td>
                      <Td>
                        <span className="text-xs font-medium block text-red-600">
                          Ext: ₹{res.externalAmount || 0}
                        </span>
                        <span className="text-xs font-medium block text-green-700">
                          Int: ₹{res.internalAmount || 0}
                        </span>
                      </Td>
                      <Td>
                        {res.resolved ? (
                          <span className="text-[10px] font-bold text-teal-700 bg-teal-50 px-2 py-0.5 rounded-full block text-center max-w-[80px]">
                            Resolved
                          </span>
                        ) : (
                          <button
                            onClick={() => {
                              setResolvingId(resolvingId === res.id ? null : res.id);
                              setResolveNotes('');
                            }}
                            className="px-3 py-1 bg-[#251913] hover:bg-[#3a261c] text-white rounded-xl text-[10px] font-bold uppercase tracking-wider transition-all"
                          >
                            Resolve
                          </button>
                        )}
                      </Td>
                    </tr>
                    {resolvingId === res.id && (
                      <tr>
                        <td colSpan={5} className="bg-amber-50/30 p-4 border-l-4 border-l-amber-500">
                          <div className="space-y-3">
                            <div>
                              <label className="block text-xs font-bold text-[#251913] uppercase tracking-wider mb-1">
                                Resolution Explanation Notes
                              </label>
                              <textarea
                                value={resolveNotes}
                                onChange={(e) => setResolveNotes(e.target.value)}
                                placeholder="Explain why this mismatch occurred or how it was resolved."
                                className="w-full p-3 text-xs bg-white border border-[#e0c0b1]/30 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#f97316]/50 focus:border-[#f97316] placeholder-[#8c7164]/40"
                                rows={2}
                              />
                            </div>
                            <div className="flex gap-2 justify-end">
                              <button
                                onClick={() => setResolvingId(null)}
                                className="px-3 py-1.5 border border-[#e0c0b1]/30 rounded-xl text-xs font-semibold text-[#8c7164] hover:bg-white hover:text-[#251913]"
                              >
                                Cancel
                              </button>
                              <button
                                onClick={() => handleResolveResult(res.id)}
                                className="px-4 py-1.5 bg-[#f97316] hover:bg-[#ea6b0e] text-white rounded-xl text-xs font-bold uppercase tracking-wider"
                              >
                                Submit Resolution
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                    {res.resolved && res.notes && (
                      <tr className="bg-green-50/10">
                        <td colSpan={5} className="px-6 py-2 text-[11px] text-[#8c7164]">
                          <strong>Resolution notes:</strong> {res.notes} 
                          <span className="text-[10px] text-[#8c7164]/60 ml-2">
                            ({fmtDate(res.resolvedAt)})
                          </span>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))
              )}
            </tbody>
          </TableWrap>
          <Pagination
            page={page}
            totalPages={totalPages}
            onPrev={() => setPage((p) => Math.max(0, p - 1))}
            onNext={() => setPage((p) => p + 1)}
          />
        </div>
      </div>
    </div>
  );
}
