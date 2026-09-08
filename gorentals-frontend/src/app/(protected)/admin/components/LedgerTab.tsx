// src/app/(protected)/admin/components/LedgerTab.tsx
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { adminService, type AdminLedgerTransaction } from '@/services/admin';
import { formatCurrency } from '@/lib/utils';
import { Pagination, Th, Td, Loader, TableWrap } from './shared';
import { supabase } from '@/lib/supabase';

interface LedgerTabProps {
  payoutTrigger: number;
}

export default function LedgerTab({ payoutTrigger }: LedgerTabProps) {
  const [transactions, setTransactions] = useState<AdminLedgerTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [account, setAccount] = useState<string>('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await adminService.getLedger(page, 20, account || undefined);
      setTransactions(d.content);
      setTotalPages(d.totalPages);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [page, account, payoutTrigger]);

  useEffect(() => {
    load();
  }, [load]);

  const loadRef = React.useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);

  useEffect(() => {
    const channel = supabase
      .channel('realtime:ledger_tab')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ledger_transactions' },
        () => { loadRef.current(); }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const fmt = (d: string) =>
    d ? new Date(d).toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    }) : '—';

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row gap-4 justify-between items-start md:items-center">
        <div className="flex gap-2 items-center">
          <select
            value={account}
            onChange={e => { setAccount(e.target.value); setPage(0); }}
            className="px-3 py-2 text-sm font-medium rounded-xl border border-[#e0c0b1]/30 bg-card focus:outline-none focus:ring-2 focus:ring-[#f97316]/50 focus:border-[#f97316]"
          >
            <option value="">All Ledger Accounts</option>
            <option value="BANK_SETTLEMENT">Bank Settlement</option>
            <option value="RENTER_ESCROW">Renter Escrow</option>
            <option value="OWNER_ESCROW">Owner Escrow</option>
            <option value="SECURITY_HOLD">Security Hold</option>
            <option value="PLATFORM_FEE">Platform Fee</option>
            <option value="TAX_TCS">Tax TCS (1%)</option>
            <option value="TAX_TDS">Tax TDS (1%)</option>
          </select>
        </div>
      </div>

      {loading ? <Loader label="ledger transactions" /> : (
        <>
          <TableWrap>
            <thead className="bg-[#251913]/[0.04]">
              <tr>
                <Th>Time</Th>
                <Th>Ledger Account</Th>
                <Th>Direction</Th>
                <Th>Amount</Th>
                <Th>Booking</Th>
                <Th>Description</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#251913]/5">
              {transactions.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-[#8c7164]">
                    No ledger entries found.
                  </td>
                </tr>
              )}
              {transactions.map(t => (
                <tr key={t.id} className="hover:bg-[#251913]/[0.02] transition-colors">
                  <Td>
                    <span className="text-[#8c7164] text-xs whitespace-nowrap">{fmt(t.createdAt)}</span>
                  </Td>
                  <Td>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                      t.account === 'PLATFORM_FEE' ? 'bg-emerald-100 text-emerald-800' :
                      t.account === 'BANK_SETTLEMENT' ? 'bg-blue-100 text-blue-800' :
                      t.account === 'RENTER_ESCROW' || t.account === 'OWNER_ESCROW' ? 'bg-amber-100 text-amber-800' :
                      'bg-gray-100 text-gray-800'
                    }`}>
                      {t.account}
                    </span>
                  </Td>
                  <Td>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider ${
                      t.direction === 'CREDIT' ? 'bg-green-100/50 text-green-700' : 'bg-rose-100/50 text-rose-700'
                    }`}>
                      {t.direction}
                    </span>
                  </Td>
                  <Td>
                    <span className={`text-sm font-bold ${
                      t.direction === 'CREDIT' ? 'text-green-700' : 'text-rose-700'
                    }`}>
                      {t.direction === 'CREDIT' ? '+' : '-'}{formatCurrency(t.amount)}
                    </span>
                  </Td>
                  <Td>
                    <span className="text-xs font-mono text-[#8c7164] truncate max-w-[100px]" title={t.bookingId}>
                      {t.bookingId.slice(0, 8)}…
                    </span>
                  </Td>
                  <Td>
                    <span className="text-xs text-[#251913] font-medium">{t.reason}</span>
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
