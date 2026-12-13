// src/app/(protected)/admin/components/PayoutAccountsTab.tsx
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { adminService, type AdminOwnerPayoutAccount } from '@/services/admin';
import { formatCurrency } from '@/lib/utils';
import { Pagination, ActionBtn, Th, Td, Loader, TableWrap } from './shared';
import { useDebouncedRealtime } from '@/hooks/useDebouncedRealtime';
import AdminConfirmModal from './AdminConfirmModal';
import { Button } from '@/components/ui/Button';
import { X } from 'lucide-react';
import toast from 'react-hot-toast';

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
  const [accountModal, setAccountModal] = useState<{ mode: 'verify' | 'reinstate'; accountId: string } | null>(null);
  const [confirmAction, setConfirmAction] = useState<{ mode: 'suspend' | 'block'; accountId: string } | null>(null);
  const [fundAccountIdInput, setFundAccountIdInput] = useState('');
  const [verificationRefInput, setVerificationRefInput] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await adminService.getOwnerPayoutAccounts(page, 20, status || undefined);
      setAccounts(d.content);
      setTotalPages(d.totalPages);
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'Failed to load payout accounts.');
    } finally {
      setLoading(false);
    }
  }, [page, status]);

  useEffect(() => {
    load();
  }, [load]);

  useDebouncedRealtime('realtime:payout_accounts_tab', [{ table: 'owner_payout_accounts' }], load);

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

  const openVerifyModal = (accountId: string) => {
    setFundAccountIdInput('');
    setVerificationRefInput('');
    setAccountModal({ mode: 'verify', accountId });
  };

  const openReinstateModal = (accountId: string) => {
    setFundAccountIdInput('');
    setVerificationRefInput('');
    setAccountModal({ mode: 'reinstate', accountId });
  };

  const handleAccountModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountModal) return;
    const { mode, accountId } = accountModal;
    const fundId = fundAccountIdInput.trim() || undefined;
    const ref = verificationRefInput.trim() || undefined;
    if (mode === 'verify') {
      await act(accountId, () => adminService.verifyOwnerPayoutAccount(accountId, fundId, ref));
    } else {
      await act(accountId, () => adminService.reinstateOwnerPayoutAccount(accountId, ref));
    }
    setAccountModal(null);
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
                          <ActionBtn label="Verify" onClick={() => openVerifyModal(a.id)} variant="success" disabled={busy === a.id} />
                          <ActionBtn label="Block" onClick={() => setConfirmAction({ mode: 'block', accountId: a.id })} variant="danger" disabled={busy === a.id} />
                        </>
                      )}
                      {a.status === 'VERIFIED' && (
                        <>
                          <ActionBtn label="Suspend" onClick={() => setConfirmAction({ mode: 'suspend', accountId: a.id })} disabled={busy === a.id} />
                          <ActionBtn label="Block" onClick={() => setConfirmAction({ mode: 'block', accountId: a.id })} variant="danger" disabled={busy === a.id} />
                        </>
                      )}
                      {(a.status === 'SUSPENDED' || a.status === 'BLOCKED') && (
                        <ActionBtn label="Reinstate" onClick={() => openReinstateModal(a.id)} variant="success" disabled={busy === a.id} />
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

      {accountModal && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-surface-lowest border border-border-subtle rounded-3xl p-6 max-w-md w-full shadow-2xl relative space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-text-primary">
                  {accountModal.mode === 'verify' ? 'Verify Payout Account' : 'Reinstate Payout Account'}
                </h3>
                <p className="text-xs text-text-secondary mt-1">
                  {accountModal.mode === 'verify'
                    ? 'Optionally record RazorpayX identifiers from manual or penny-drop verification.'
                    : 'Optionally record a verification reference before reinstating this payout account.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAccountModal(null)}
                disabled={busy === accountModal.accountId}
                aria-label="Close modal"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-text-muted hover:text-text-primary hover:bg-surface-subtle transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAccountModalSubmit} className="space-y-4">
              {accountModal.mode === 'verify' && (
                <div>
                  <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1.5">
                    RazorpayX Fund Account ID (Optional)
                  </label>
                  <input
                    type="text"
                    value={fundAccountIdInput}
                    onChange={(e) => setFundAccountIdInput(e.target.value)}
                    placeholder="e.g. fa_00000000000001"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-border-subtle bg-surface-subtle text-text-primary text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary font-mono"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1.5">
                  {accountModal.mode === 'verify'
                    ? 'Penny-drop Verification Reference (Optional)'
                    : 'Verification Reference (Optional)'}
                </label>
                <input
                  type="text"
                  value={verificationRefInput}
                  onChange={(e) => setVerificationRefInput(e.target.value)}
                  placeholder="e.g. UTR or manual verification ref"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-border-subtle bg-surface-subtle text-text-primary text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAccountModal(null)}
                  disabled={busy === accountModal.accountId}
                  className="min-h-[44px] rounded-xl font-bold"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={busy === accountModal.accountId}
                  className="min-h-[44px] rounded-xl font-bold"
                >
                  {accountModal.mode === 'verify' ? 'Confirm Verification' : 'Reinstate Account'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
      <AdminConfirmModal
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        title={confirmAction?.mode === 'suspend' ? 'Suspend payout account?' : 'Block payout account?'}
        description={
          confirmAction?.mode === 'suspend'
            ? 'Suspending this payout account will place pending/initiated payouts for this owner on hold.'
            : 'Blocking this payout account will block disbursements and place pending/initiated payouts on hold.'
        }
        confirmLabel={confirmAction?.mode === 'suspend' ? 'Suspend Account' : 'Block Account'}
        variant={confirmAction?.mode === 'suspend' ? 'warning' : 'danger'}
        loading={Boolean(confirmAction && busy === confirmAction.accountId)}
        onConfirm={async () => {
          if (!confirmAction) return;
          const target = confirmAction;
          await act(target.accountId, () =>
            target.mode === 'suspend'
              ? adminService.suspendOwnerPayoutAccount(target.accountId)
              : adminService.blockOwnerPayoutAccount(target.accountId)
          );
          setConfirmAction(null);
        }}
      />
    </div>
  );
}
