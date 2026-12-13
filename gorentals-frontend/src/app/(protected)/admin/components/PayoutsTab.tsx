// src/app/(protected)/admin/components/PayoutsTab.tsx
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { adminService, type AdminPayout } from '@/services/admin';
import { useDebounce } from '@/hooks/useDebounce';
import { formatCurrency } from '@/lib/utils';
import { Pagination, ActionBtn, Th, Td, SearchBar, Loader, TableWrap } from './shared';
import { useDebouncedRealtime } from '@/hooks/useDebouncedRealtime';
import AdminConfirmModal from './AdminConfirmModal';
import toast from 'react-hot-toast';

interface PayoutsTabProps {
  payoutTrigger: number;
  onPayoutAltered: () => void;
}

export default function PayoutsTab({ payoutTrigger, onPayoutAltered }: PayoutsTabProps) {
  const [payouts, setPayouts] = useState<AdminPayout[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [status, setStatus] = useState<string>('');
  const [ownerId, setOwnerId] = useState<string>('');
  const debouncedOwnerId = useDebounce(ownerId, 350);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{ mode: 'hold' | 'success' | 'fail'; id: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await adminService.getPayouts(page, 20, status || undefined, debouncedOwnerId || undefined);
      setPayouts(d.content);
      setTotalPages(d.totalPages);
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'Failed to load payouts.');
    } finally {
      setLoading(false);
    }
  }, [page, status, debouncedOwnerId, payoutTrigger]);

  useEffect(() => {
    load();
  }, [load]);

  useDebouncedRealtime('realtime:payouts_tab', [{ table: 'payouts' }], load);

  useEffect(() => {
    setPage(0);
  }, [debouncedOwnerId]);

  const act = async (id: string, fn: () => Promise<any>) => {
    setBusy(id);
    try {
      await fn();
      await load();
      onPayoutAltered();
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'Action failed. Check logs.');
    } finally {
      setBusy(null);
    }
  };

  const openFailModal = (id: string) => {
    setConfirmAction({ mode: 'fail', id });
  };

  const fmt = (d: string | null) =>
    d ? new Date(d).toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    }) : '—';

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row gap-4 justify-between items-start md:items-center">
        <div className="flex flex-wrap gap-2 items-center">
          <select
            value={status}
            onChange={e => { setStatus(e.target.value); setPage(0); }}
            className="px-3 py-2 text-sm font-medium rounded-xl border border-[#e0c0b1]/30 bg-card focus:outline-none focus:ring-2 focus:ring-[#f97316]/50 focus:border-[#f97316]"
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="INITIATED">Initiated</option>
            <option value="SUCCESS">Success</option>
            <option value="FAILED">Failed</option>
            <option value="ON_HOLD">On Hold</option>
          </select>
          <SearchBar value={ownerId} onChange={v => { setOwnerId(v); setPage(0); }} placeholder="Filter by Owner UUID" />
        </div>
      </div>

      {loading ? <Loader label="payouts" /> : (
        <>
          <TableWrap>
            <thead className="bg-[#251913]/[0.04]">
              <tr>
                <Th>Booking</Th>
                <Th>Owner</Th>
                <Th>Amounts (Gross / TDS / Net)</Th>
                <Th>Status</Th>
                <Th>Schedule / Executed</Th>
                <Th>Gateway Ref</Th>
                <Th>Actions</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#251913]/5">
              {payouts.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-[#8c7164]">
                    No payouts found matching criteria.
                  </td>
                </tr>
              )}
              {payouts.map(p => (
                <tr key={p.id} className="hover:bg-[#251913]/[0.02] transition-colors">
                  <Td>
                    <span className="block text-xs font-mono text-[#251913] truncate max-w-[100px]" title={p.bookingId}>
                      {p.bookingId.slice(0, 8)}…
                    </span>
                  </Td>
                  <Td>
                    <span className="block text-xs font-mono text-[#8c7164] truncate max-w-[100px]" title={p.ownerId}>
                      {p.ownerId.slice(0, 8)}…
                    </span>
                  </Td>
                  <Td>
                    <div className="text-xs">
                      <div className="font-bold text-[#251913]">{formatCurrency(p.grossAmount)} Gross</div>
                      <div className="text-[#8c7164]">{formatCurrency(p.tdsAmount)} TDS (1%)</div>
                      <div className="font-bold text-emerald-700">{formatCurrency(p.netAmount)} Net</div>
                    </div>
                  </Td>
                  <Td>
                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                      p.status === 'SUCCESS' ? 'bg-emerald-100 text-emerald-800' :
                      p.status === 'FAILED' ? 'bg-red-100 text-red-800' :
                      p.status === 'ON_HOLD' ? 'bg-amber-100 text-amber-800' :
                      p.status === 'INITIATED' ? 'bg-blue-100 text-blue-800' :
                      'bg-gray-100 text-gray-800'
                    }`}>
                      {p.status}
                    </span>
                    {p.failureReason && (
                      <span className="block text-[10px] text-red-500 mt-1 max-w-[150px] truncate" title={p.failureReason}>
                        {p.failureReason}
                      </span>
                    )}
                  </Td>
                  <Td>
                    <div className="text-[11px] text-[#8c7164] space-y-0.5">
                      <div>Scheduled: {fmt(p.scheduledAt)}</div>
                      <div>Executed: {fmt(p.executedAt)}</div>
                    </div>
                  </Td>
                  <Td>
                    <div className="text-[11px] font-mono text-[#8c7164]">
                      {p.rpPayoutId ? (
                        <span className="bg-card px-1.5 py-0.5 rounded border border-[#e0c0b1]/30">{p.rpPayoutId}</span>
                      ) : '—'}
                    </div>
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1.5">
                      {p.status === 'ON_HOLD' && (
                        <ActionBtn label="Release" onClick={() => act(p.id, () => adminService.releasePayout(p.id))} variant="success" disabled={busy === p.id} />
                      )}
                      {p.status === 'PENDING' && (
                        <>
                          <ActionBtn label="Hold" onClick={() => setConfirmAction({ mode: 'hold', id: p.id })} disabled={busy === p.id} />
                          <ActionBtn label="Success" onClick={() => setConfirmAction({ mode: 'success', id: p.id })} variant="success" disabled={busy === p.id} />
                          <ActionBtn label="Fail" onClick={() => openFailModal(p.id)} variant="danger" disabled={busy === p.id} />
                        </>
                      )}
                      {p.status === 'INITIATED' && (
                        <>
                          <ActionBtn label="Success" onClick={() => setConfirmAction({ mode: 'success', id: p.id })} variant="success" disabled={busy === p.id} />
                          <ActionBtn label="Fail" onClick={() => openFailModal(p.id)} variant="danger" disabled={busy === p.id} />
                        </>
                      )}
                      {p.status === 'FAILED' && (
                        <ActionBtn label="Force Success" onClick={() => setConfirmAction({ mode: 'success', id: p.id })} variant="success" disabled={busy === p.id} />
                      )}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <Pagination page={page} totalPages={totalPages}
            onPrev={() => setPage(p => p - 1)} onNext={() => setPage(p => p + 1)} />
        </>
      )}

      <AdminConfirmModal
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        title={
          confirmAction?.mode === 'hold'
            ? 'Place payout on hold?'
            : confirmAction?.mode === 'success'
            ? 'Force payout as SUCCESS?'
            : 'Mark payout as FAILED?'
        }
        description={
          confirmAction?.mode === 'hold'
            ? 'Holding this payout pauses automatic disbursements until manually released.'
            : confirmAction?.mode === 'success'
            ? 'This will commit the payout ledger settlement via process_payout_success. Ensure bank/RazorpayX transfer actually succeeded.'
            : 'Provide an audit reason for manually marking this payout as failed.'
        }
        confirmLabel={
          confirmAction?.mode === 'hold'
            ? 'Hold Payout'
            : confirmAction?.mode === 'success'
            ? 'Confirm Force Success'
            : 'Confirm Fail'
        }
        variant={confirmAction?.mode === 'fail' ? 'danger' : confirmAction?.mode === 'hold' ? 'warning' : 'primary'}
        requireReason={confirmAction?.mode === 'fail'}
        reasonLabel="Failure Reason"
        reasonPlaceholder="Enter failure reason (min 3 characters)"
        loading={Boolean(confirmAction && busy === confirmAction.id)}
        onConfirm={async (reason) => {
          if (!confirmAction) return;
          const target = confirmAction;
          if (target.mode === 'hold') {
            await act(target.id, () => adminService.holdPayout(target.id));
          } else if (target.mode === 'success') {
            await act(target.id, () => adminService.forceSuccessPayout(target.id));
          } else {
            await act(target.id, () => adminService.forceFailedPayout(target.id, reason || 'Manual override'));
          }
          setConfirmAction(null);
        }}
      />
    </div>
  );
}
