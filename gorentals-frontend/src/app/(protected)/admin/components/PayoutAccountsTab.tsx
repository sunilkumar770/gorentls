// src/app/(protected)/admin/components/PayoutAccountsTab.tsx
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { adminService, type AdminOwnerPayoutAccount } from '@/services/admin';
import { formatCurrency } from '@/lib/utils';
import { Pagination, ActionBtn, Th, Td, Loader, TableWrap } from './shared';
import { supabase } from '@/lib/supabase';

interface PayoutAccountsTabProps {
  onPayoutAltered: () => void;
}

export default function PayoutAccountsTab({ onPayoutAltered }: PayoutAccountsTabProps) {
  const [accounts, setAccounts] = useState<AdminOwnerPayoutAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [status, setStatus] = useState<string>('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await adminService.getOwnerPayoutAccounts(page, 20, status || undefined);
      setAccounts(d.content);
      setTotalPages(d.totalPages);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [page, status]);

  useEffect(() => {
    load();
  }, [load]);

  const loadRef = React.useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);

  useEffect(() => {
    const channel = supabase
      .channel('realtime:payout_accounts_tab')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'owner_payout_accounts' },
        () => { loadRef.current(); }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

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

  const handleVerify = async (accountId: string) => {
    const fundAccountId = prompt('Enter RazorpayX Fund Account ID (Optional):');
    if (fundAccountId === null) return;
    const ref = prompt('Enter Penny-drop Verification Reference (Optional):');
    if (ref === null) return;
    await act(accountId, () => adminService.verifyOwnerPayoutAccount(accountId, fundAccountId || undefined, ref || undefined));
  };

  const handleReinstate = async (accountId: string) => {
    const ref = prompt('Enter Verification Reference (Optional):');
    if (ref === null) return;
    await act(accountId, () => adminService.reinstateOwnerPayoutAccount(accountId, ref || undefined));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row gap-4 justify-between items-start md:items-center">
        <select
          value={status}
          onChange={e => { setStatus(e.target.value); setPage(0); }}
          className="px-3 py-2 text-sm font-medium rounded-xl border border-[#e0c0b1]/30 bg-card focus:outline-none focus:ring-2 focus:ring-[#f97316]/50 focus:border-[#f97316]"
        >
          <option value="">All Account Statuses</option>
          <option value="PENDING">Pending Verification</option>
          <option value="VERIFIED">Verified</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="BLOCKED">Blocked</option>
        </select>
      </div>

      {loading ? <Loader label="owner payout accounts" /> : (
        <>
          <TableWrap>
            <thead className="bg-[#251913]/[0.04]">
              <tr>
                <Th>Owner</Th>
                <Th>Account Type</Th>
                <Th>Account Details</Th>
                <Th>Fund Account ID</Th>
                <Th>Status</Th>
                <Th>Verification Ref</Th>
                <Th>Actions</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#251913]/5">
              {accounts.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-[#8c7164]">
                    No payout accounts registered.
                  </td>
                </tr>
              )}
              {accounts.map(a => (
                <tr key={a.id} className="hover:bg-[#251913]/[0.02] transition-colors">
                  <Td>
                    <span className="block text-xs font-mono text-[#251913] truncate max-w-[100px]" title={a.ownerId}>
                      {a.ownerId.slice(0, 8)}…
                    </span>
                  </Td>
                  <Td>
                    <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-purple-100 text-purple-800">
                      {a.accountType}
                    </span>
                  </Td>
                  <Td>
                    {a.accountType === 'BANK' ? (
                      <div className="text-xs">
                        <div className="font-medium text-[#251913]">A/C: {a.accountNumber}</div>
                        <div className="text-[#8c7164] font-mono">IFSC: {a.ifsc}</div>
                      </div>
                    ) : (
                      <div className="text-xs font-medium text-[#251913]">{a.upiId}</div>
                    )}
                  </Td>
                  <Td>
                    <span className="text-xs font-mono text-[#8c7164]">
                      {a.fundAccountId || '—'}
                    </span>
                  </Td>
                  <Td>
                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                      a.status === 'VERIFIED' ? 'bg-emerald-100 text-emerald-800' :
                      a.status === 'PENDING' ? 'bg-amber-100 text-amber-800' :
                      'bg-red-100 text-red-800'
                    }`}>
                      {a.status}
                    </span>
                  </Td>
                  <Td>
                    <span className="text-xs text-[#8c7164]">
                      {a.verificationRef || '—'}
                    </span>
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1.5">
                      {a.status === 'PENDING' && (
                        <>
                          <ActionBtn label="Verify" onClick={() => handleVerify(a.id)} variant="success" disabled={busy === a.id} />
                          <ActionBtn label="Block" onClick={() => act(a.id, () => adminService.blockOwnerPayoutAccount(a.id))} variant="danger" disabled={busy === a.id} />
                        </>
                      )}
                      {a.status === 'VERIFIED' && (
                        <>
                          <ActionBtn label="Suspend" onClick={() => act(a.id, () => adminService.suspendOwnerPayoutAccount(a.id))} disabled={busy === a.id} />
                          <ActionBtn label="Block" onClick={() => act(a.id, () => adminService.blockOwnerPayoutAccount(a.id))} variant="danger" disabled={busy === a.id} />
                        </>
                      )}
                      {(a.status === 'SUSPENDED' || a.status === 'BLOCKED') && (
                        <ActionBtn label="Reinstate" onClick={() => handleReinstate(a.id)} variant="success" disabled={busy === a.id} />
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
