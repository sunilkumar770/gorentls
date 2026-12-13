// src/app/(protected)/admin/components/DisputesTab.tsx
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { resolveDisputeAction } from '@/app/actions/admin';
import { formatCurrency } from '@/lib/utils';
import { StatusBadge, Pagination, ActionBtn, Th, Td, Loader, TableWrap } from './shared';
import { useDebouncedRealtime } from '@/hooks/useDebouncedRealtime';
import toast from 'react-hot-toast';

const PAGE_SIZE = 20;
const STATUS_FILTERS = ['ALL', 'OPEN', 'UNDER_REVIEW', 'RESOLVED_OWNER', 'RESOLVED_RENTER', 'RESOLVED_SPLIT'] as const;
type DisputeStatusFilter = (typeof STATUS_FILTERS)[number];
type ResolutionType = 'RESOLVED_OWNER' | 'RESOLVED_RENTER' | 'RESOLVED_SPLIT';

interface AdminDisputeRow {
  id: string;
  booking_id: string;
  opened_by_role: string;
  status: string;
  reason_code: string;
  description: string;
  owner_amount: number | null;
  renter_amount: number | null;
  resolution_notes: string | null;
  created_at: string;
  booking?: {
    id: string;
    total_amount: number | null;
    status: string | null;
    listings?: { title?: string | null; city?: string | null } | null;
  } | null;
}

export default function DisputesTab() {
  const [disputes, setDisputes] = useState<AdminDisputeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [statusFilter, setStatusFilter] = useState<DisputeStatusFilter>('ALL');

  const [selectedDispute, setSelectedDispute] = useState<AdminDisputeRow | null>(null);
  const [resolution, setResolution] = useState<ResolutionType>('RESOLVED_RENTER');
  const [ownerAmount, setOwnerAmount] = useState('0');
  const [renterAmount, setRenterAmount] = useState('0');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const from = page * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;

      let query = supabase
        .from('disputes')
        .select(
          `
          *,
          booking:bookings(
            id, total_amount, status,
            listings(title, city)
          )
        `,
          { count: 'exact' }
        )
        .order('created_at', { ascending: false })
        .range(from, to);

      if (statusFilter !== 'ALL') {
        query = query.eq('status', statusFilter);
      }

      const { data, count, error } = await query;
      if (error) throw error;

      setDisputes((data || []) as AdminDisputeRow[]);
      setTotalPages(Math.ceil((count || 0) / PAGE_SIZE));
    } catch (e) {
      console.error('[DisputesTab] Failed to load disputes:', e);
      toast.error('Failed to load disputes.');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  useDebouncedRealtime('realtime:disputes_tab', [{ table: 'disputes' }], load);

  const handleOpenResolve = (d: AdminDisputeRow) => {
    const total = Number(d.booking?.total_amount || 0);
    setSelectedDispute(d);
    setResolution('RESOLVED_RENTER');
    setOwnerAmount('0');
    setRenterAmount(String(total));
    setResolutionNotes('');
  };

  const handleSubmitResolve = async () => {
    if (!selectedDispute) return;
    if (resolutionNotes.trim().length < 5) {
      toast.error('Resolution notes must be at least 5 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await resolveDisputeAction({
        disputeId: selectedDispute.id,
        resolution,
        ownerAmount: Math.max(0, Number(ownerAmount) || 0),
        renterAmount: Math.max(0, Number(renterAmount) || 0),
        resolutionNotes: resolutionNotes.trim(),
      });
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success('Dispute resolved successfully.');
        setSelectedDispute(null);
        await load();
      }
    } catch (err: any) {
      toast.error(err?.message || 'Dispute resolution failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && disputes.length === 0) return <Loader label="disputes" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((s) => (
          <button
            key={s}
            onClick={() => {
              setPage(0);
              setStatusFilter(s);
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-all ${
              statusFilter === s
                ? 'bg-[#f97316] text-white shadow-sm'
                : 'bg-card text-[#8c7164] hover:text-[#251913] border border-[#e0c0b1]/30'
            }`}
          >
            {s.replace('_', ' ')}
          </button>
        ))}
      </div>

      <TableWrap>
        <thead className="bg-[#251913]/[0.04]">
          <tr>
            <Th>Booking / Listing</Th>
            <Th>Opened By</Th>
            <Th>Reason & Details</Th>
            <Th>Booking Total</Th>
            <Th>Status</Th>
            <Th>Actions</Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#251913]/5">
          {disputes.length === 0 && (
            <tr>
              <td colSpan={6} className="px-4 py-12 text-center text-[#8c7164]">
                No disputes found.
              </td>
            </tr>
          )}
          {disputes.map((d) => {
            const resolvable = d.status === 'OPEN' || d.status === 'UNDER_REVIEW';
            return (
              <tr key={d.id} className="hover:bg-[#251913]/[0.02] transition-colors">
                <Td>
                  <span className="font-semibold text-[#251913] block max-w-[180px] truncate">
                    {d.booking?.listings?.title || 'Booking'}
                  </span>
                  <span className="text-[11px] font-mono text-[#8c7164]">
                    {d.booking_id.slice(0, 8)}…
                  </span>
                </Td>
                <Td>
                  <StatusBadge status={d.opened_by_role} />
                  <span className="block text-[11px] text-[#8c7164] mt-1">
                    {new Date(d.created_at).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </span>
                </Td>
                <Td>
                  <span className="font-semibold text-xs text-[#251913] block">{d.reason_code}</span>
                  <span className="text-xs text-[#8c7164] line-clamp-2 max-w-[260px]">{d.description}</span>
                </Td>
                <Td>
                  <span className="font-semibold text-[#251913]">
                    {formatCurrency(Number(d.booking?.total_amount || 0))}
                  </span>
                  {(d.owner_amount !== null || d.renter_amount !== null) && (
                    <span className="block text-[11px] text-[#8c7164]">
                      O: {formatCurrency(Number(d.owner_amount || 0))} · R:{' '}
                      {formatCurrency(Number(d.renter_amount || 0))}
                    </span>
                  )}
                </Td>
                <Td><StatusBadge status={d.status} /></Td>
                <Td>
                  {resolvable ? (
                    <ActionBtn
                      label="Resolve"
                      variant="default"
                      onClick={() => handleOpenResolve(d)}
                    />
                  ) : (
                    <span className="text-xs text-[#8c7164]">
                      {d.resolution_notes ? 'Resolved' : 'Closed'}
                    </span>
                  )}
                </Td>
              </tr>
            );
          })}
        </tbody>
      </TableWrap>

      <Pagination
        page={page}
        totalPages={totalPages}
        onPrev={() => setPage((p) => Math.max(0, p - 1))}
        onNext={() => setPage((p) => p + 1)}
      />

      {selectedDispute && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl border border-[#e0c0b1]/30 space-y-4">
            <h3 className="text-lg font-bold text-[#251913]">Resolve Escrow Dispute</h3>
            <p className="text-xs text-[#8c7164]">
              Reason: <strong>{selectedDispute.reason_code}</strong> — {selectedDispute.description}
            </p>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#251913] mb-1">
                Resolution Outcome
              </label>
              <select
                value={resolution}
                onChange={(e) => setResolution(e.target.value as ResolutionType)}
                className="w-full rounded-xl border border-[#e0c0b1]/40 p-2.5 text-sm bg-white"
              >
                <option value="RESOLVED_RENTER">Refund Renter</option>
                <option value="RESOLVED_OWNER">Release to Owner</option>
                <option value="RESOLVED_SPLIT">Split Settlement</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#251913] mb-1">
                  Owner Amount (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={ownerAmount}
                  onChange={(e) => setOwnerAmount(e.target.value)}
                  className="w-full rounded-xl border border-[#e0c0b1]/40 p-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#251913] mb-1">
                  Renter Refund (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={renterAmount}
                  onChange={(e) => setRenterAmount(e.target.value)}
                  className="w-full rounded-xl border border-[#e0c0b1]/40 p-2.5 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#251913] mb-1">
                Resolution Notes
              </label>
              <textarea
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                rows={3}
                placeholder="Document evidence and final split justification…"
                className="w-full rounded-xl border border-[#e0c0b1]/40 p-3 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setSelectedDispute(null)}
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#8c7164] border border-[#e0c0b1]/30 hover:bg-[#251913]/5"
              >
                Cancel
              </button>
              <button
                onClick={handleSubmitResolve}
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[#f97316] text-white hover:bg-[#ea6b0e] disabled:opacity-50"
              >
                {submitting ? 'Resolving…' : 'Confirm Resolution'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
