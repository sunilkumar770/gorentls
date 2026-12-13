// src/app/(protected)/admin/components/ListingsTab.tsx
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { adminService, type AdminListing } from '@/services/admin';
import { formatCurrency } from '@/lib/utils';
import { StatusBadge, Pagination, ActionBtn, Th, Td, Loader, TableWrap } from './shared';
import { useDebouncedRealtime } from '@/hooks/useDebouncedRealtime';
import AdminConfirmModal from './AdminConfirmModal';
import toast from 'react-hot-toast';

export default function ListingsTab() {
  const [listings, setListings] = useState<AdminListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [filter, setFilter] = useState<'all' | 'pending'>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{ mode: 'reject' | 'delete'; id: string; label: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = filter === 'all'
        ? await adminService.getAllListings(page)
        : await adminService.getPendingListings(page);
      setListings(d.content);
      setTotalPages(d.totalPages);
    } catch (e: any) { 
      console.error(e);
      toast.error(e?.message || 'Failed to load listings.');
    } finally { 
      setLoading(false); 
    }
  }, [page, filter]);

  useEffect(() => { load(); }, [load]);

  useDebouncedRealtime('realtime:listings_tab', [{ table: 'listings' }], load);

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await fn();
      await load();
    } catch (e: any) {
      console.error(e);
      const errMsg = e.response?.data?.message || e.message || "An unexpected error occurred.";
      toast.error(`Action Failed: ${errMsg}`);
    } finally {
      setBusy(null);
    }
  };

  const getStatus = (l: AdminListing) => l.approvalStatus || (l.is_published ? 'LIVE' : (l.verification_status || 'DRAFT'));

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {(['all', 'pending'] as const).map(f => (
          <button key={f} onClick={() => { setFilter(f); setPage(0); }}
            className={`px-4 py-1.5 rounded-xl text-sm font-semibold transition-colors ${filter === f
                ? 'bg-[#f97316] text-white shadow-sm'
                : 'bg-[#251913]/5 text-[#8c7164] hover:bg-[#251913]/10'
              }`}>
            {f === 'all' ? 'All Listings' : 'Pending Approval'}
          </button>
        ))}
      </div>

      {loading ? <Loader label="listings" /> : (
        <>
          <TableWrap>
            <thead className="bg-[#251913]/[0.04]">
              <tr>
                <Th>Title</Th>
                <Th>Category</Th>
                <Th>City</Th>
                <Th>Owner</Th>
                <Th>Price/Day</Th>
                <Th>Status</Th>
                <Th>Actions</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#251913]/5">
              {listings.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-[#8c7164]">
                    No listings found.
                  </td>
                </tr>
              )}
              {listings.map((l: AdminListing) => (
                <tr key={l.id} className="hover:bg-[#251913]/[0.02] transition-colors">
                  <Td>
                    <span className="font-semibold text-[#251913] block max-w-[160px] truncate">{l.title}</span>
                    {((l as any).registration_number || (l as any).permit_type) && (
                      <span className="block text-[11px] text-[#8c7164] font-mono truncate max-w-[180px]">
                        {(l as any).registration_number || 'No Reg#'} • {(l as any).permit_type || 'N/A'}
                      </span>
                    )}
                  </Td>
                  <Td><span className="text-[#8c7164]">{l.category || '—'}</span></Td>
                  <Td><span className="text-[#8c7164]">{l.city || '—'}</span></Td>
                  <Td>
                    <span className="text-[#251913] font-medium">{l.ownerName || l.owner?.fullName || '—'}</span>
                    <span className="block text-xs text-[#8c7164]">{l.owner?.email || ''}</span>
                  </Td>
                  <Td>
                    <span className="font-medium text-[#251913]">
                      {formatCurrency(l.pricePerDay ?? l.price_per_day ?? l.rentalPricePerDay ?? 0)}
                    </span>
                  </Td>
                  <Td><StatusBadge status={getStatus(l)} /></Td>
                  <Td>
                    <div className="flex gap-1.5 flex-wrap">
                      {(getStatus(l) === 'PENDING' || l.approvalStatus === 'PENDING') && (
                        <>
                          <ActionBtn label="Approve" variant="success"
                            disabled={busy === l.id}
                            onClick={() => act(l.id, () => adminService.approveListing(l.id))} />
                          <ActionBtn label="Reject" variant="danger"
                            disabled={busy === l.id}
                            onClick={() => setConfirmAction({ mode: 'reject', id: l.id, label: l.title })} />
                        </>
                      )}
                      <ActionBtn label="Delete" variant="danger"
                        disabled={busy === l.id}
                        onClick={() => setConfirmAction({ mode: 'delete', id: l.id, label: l.title })} />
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
        title={confirmAction?.mode === 'reject' ? 'Reject listing?' : 'Delete listing permanently?'}
        description={
          confirmAction?.mode === 'reject'
            ? `Rejecting "${confirmAction.label}" unpublishes it and disables booking.`
            : confirmAction
            ? `Are you sure you want to permanently remove "${confirmAction.label}"? This action cannot be undone.`
            : ''
        }
        confirmLabel={confirmAction?.mode === 'reject' ? 'Reject Listing' : 'Delete Listing'}
        variant={confirmAction?.mode === 'reject' ? 'warning' : 'danger'}
        loading={Boolean(confirmAction && busy === confirmAction.id)}
        onConfirm={async () => {
          if (!confirmAction) return;
          const target = confirmAction;
          await act(target.id, () =>
            target.mode === 'reject' ? adminService.rejectListing(target.id) : adminService.deleteListing(target.id)
          );
          setConfirmAction(null);
        }}
      />
    </div>
  );
}
