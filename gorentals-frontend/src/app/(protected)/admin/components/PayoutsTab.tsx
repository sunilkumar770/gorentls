// src/app/(protected)/admin/components/PayoutsTab.tsx
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { adminService, type AdminPayout } from '@/services/admin';
import { useDebounce } from '@/hooks/useDebounce';
import { formatCurrency } from '@/lib/utils';
import { Pagination, ActionBtn, Th, Td, SearchBar, Loader, TableWrap } from './shared';
import { supabase } from '@/lib/supabase';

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

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await adminService.getPayouts(page, 20, status || undefined, debouncedOwnerId || undefined);
      setPayouts(d.content);
      setTotalPages(d.totalPages);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [page, status, debouncedOwnerId, payoutTrigger]);

  useEffect(() => {
    load();
  }, [load]);

  const loadRef = React.useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);

  useEffect(() => {
    const channel = supabase
      .channel('realtime:payouts_tab')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'payouts' },
        () => { loadRef.current(); }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    setPage(0);
  }, [debouncedOwnerId]);

  const act = async (id: string, fn: () => Promise<any>) => {
    setBusy(id);
    try {
      await fn();
      await load();
      onPayoutAltered();
    } catch (e) {
      console.error(e);
      alert('Action failed. Check logs.');
    } finally {
      setBusy(null);
    }
  };

  const forceFailed = async (id: string) => {
    const reason = prompt('Enter failure reason:', 'Manual override');
    if (reason === null) return;
    await act(id, () => adminService.forceFailedPayout(id, reason));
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
                          <ActionBtn label="Hold" onClick={() => act(p.id, () => adminService.holdPayout(p.id))} disabled={busy === p.id} />
                          <ActionBtn label="Success" onClick={() => act(p.id, () => adminService.forceSuccessPayout(p.id))} variant="success" disabled={busy === p.id} />
                          <ActionBtn label="Fail" onClick={() => forceFailed(p.id)} variant="danger" disabled={busy === p.id} />
                        </>
                      )}
                      {p.status === 'INITIATED' && (
                        <>
                          <ActionBtn label="Success" onClick={() => act(p.id, () => adminService.forceSuccessPayout(p.id))} variant="success" disabled={busy === p.id} />
                          <ActionBtn label="Fail" onClick={() => forceFailed(p.id)} variant="danger" disabled={busy === p.id} />
                        </>
                      )}
                      {p.status === 'FAILED' && (
                        <ActionBtn label="Force Success" onClick={() => act(p.id, () => adminService.forceSuccessPayout(p.id))} variant="success" disabled={busy === p.id} />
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
    </div>
  );
}
