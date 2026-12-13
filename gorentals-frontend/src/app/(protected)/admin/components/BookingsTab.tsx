// src/app/(protected)/admin/components/BookingsTab.tsx
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { adminService, type AdminBooking } from '@/services/admin';
import { adminCancelBookingAction } from '@/app/actions/admin';
import { formatCurrency } from '@/lib/utils';
import { StatusBadge, Pagination, SearchBar, ActionBtn, Th, Td, Loader, TableWrap } from './shared';
import { useDebouncedRealtime } from '@/hooks/useDebouncedRealtime';
import toast from 'react-hot-toast';

const STATUS_FILTERS = ['ALL', 'PENDING_PAYMENT', 'CONFIRMED', 'IN_USE', 'COMPLETED', 'CANCELLED'] as const;
type BookingStatusFilter = (typeof STATUS_FILTERS)[number];

export default function BookingsTab() {
  const [bookings, setBookings] = useState<AdminBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [statusFilter, setStatusFilter] = useState<BookingStatusFilter>('ALL');
  const [search, setSearch] = useState('');

  // Cancel modal state
  const [cancellingBooking, setCancellingBooking] = useState<AdminBooking | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [enqueueRefund, setEnqueueRefund] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await adminService.getAllBookings(page, 20, { status: statusFilter });
      setBookings(d.content);
      setTotalPages(d.totalPages);
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'Failed to load bookings.');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  useDebouncedRealtime('realtime:bookings_tab', [{ table: 'bookings' }], load);

  const handleFilterChange = (next: BookingStatusFilter) => {
    setPage(0);
    setStatusFilter(next);
  };

  const handleConfirmCancel = async () => {
    if (!cancellingBooking) return;
    if (cancelReason.trim().length < 3) {
      toast.error('Please enter a cancellation reason (min 3 chars).');
      return;
    }
    setSubmitting(true);
    try {
      const res = await adminCancelBookingAction(cancellingBooking.id, cancelReason.trim(), enqueueRefund);
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success('Booking cancelled successfully.');
        setCancellingBooking(null);
        setCancelReason('');
        await load();
      }
    } catch (err: any) {
      toast.error(err?.message || 'Booking cancellation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredBookings = bookings.filter((b) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      b.id.toLowerCase().includes(q) ||
      (b.listing?.title || '').toLowerCase().includes(q) ||
      (b.listing?.city || '').toLowerCase().includes(q) ||
      (b.renter?.fullName || '').toLowerCase().includes(q) ||
      (b.renter?.email || '').toLowerCase().includes(q) ||
      (b.listing?.owner?.fullName || '').toLowerCase().includes(q) ||
      (b.listing?.owner?.email || '').toLowerCase().includes(q)
    );
  });

  const fmt = (d: string) =>
    d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

  if (loading && bookings.length === 0) return <Loader label="bookings" />;

  return (
    <div className="space-y-4">
      {/* Status Chips & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {STATUS_FILTERS.map((s) => (
            <button
              key={s}
              onClick={() => handleFilterChange(s)}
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
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search listing, renter, owner…"
        />
      </div>

      <TableWrap>
        <thead className="bg-[#251913]/[0.04]">
          <tr>
            <Th>Listing</Th>
            <Th>Renter</Th>
            <Th>Owner</Th>
            <Th>Dates</Th>
            <Th>Amount</Th>
            <Th>Status</Th>
            <Th>Payment</Th>
            <Th>Actions</Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#251913]/5">
          {filteredBookings.length === 0 && (
            <tr>
              <td colSpan={8} className="px-4 py-12 text-center text-[#8c7164]">
                No bookings found.
              </td>
            </tr>
          )}
          {filteredBookings.map((b) => {
            const cancellable = b.status !== 'CANCELLED' && b.status !== 'COMPLETED';
            return (
              <tr key={b.id} className="hover:bg-[#251913]/[0.02] transition-colors">
                <Td>
                  <span className="font-semibold text-[#251913] block max-w-[140px] truncate">{b.listing?.title}</span>
                  <span className="text-xs text-[#8c7164]">{b.listing?.city}</span>
                </Td>
                <Td>
                  <span className="font-medium text-[#251913]">{b.renter?.fullName}</span>
                  <span className="block text-xs text-[#8c7164]">{b.renter?.email}</span>
                </Td>
                <Td>
                  <span className="text-[#251913]">{b.listing?.owner?.fullName}</span>
                  <span className="block text-xs text-[#8c7164]">{b.listing?.owner?.email}</span>
                </Td>
                <Td>
                  <span className="text-[#8c7164] text-xs">{fmt(b.startDate)}</span>
                  <span className="block text-[#8c7164] text-xs">→ {fmt(b.endDate)}</span>
                </Td>
                <Td>
                  <span className="font-semibold text-[#251913]">{formatCurrency(b.totalAmount)}</span>
                  <span className="block text-xs text-[#8c7164]">{b.totalDays}d</span>
                </Td>
                <Td><StatusBadge status={b.status} /></Td>
                <Td><StatusBadge status={b.paymentStatus} /></Td>
                <Td>
                  {cancellable ? (
                    <ActionBtn
                      label="Cancel"
                      variant="danger"
                      onClick={() => {
                        setCancellingBooking(b);
                        setCancelReason('');
                        setEnqueueRefund(b.paymentStatus === 'PAID');
                      }}
                    />
                  ) : (
                    <span className="text-xs text-[#8c7164]">—</span>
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

      {/* Cancel Booking Modal */}
      {cancellingBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl border border-[#e0c0b1]/30 space-y-4">
            <h3 className="text-lg font-bold text-[#251913]">Cancel Booking</h3>
            <p className="text-xs text-[#8c7164]">
              Cancelling <strong>{cancellingBooking.listing?.title}</strong> for{' '}
              <strong>{cancellingBooking.renter?.fullName || cancellingBooking.renter?.email}</strong>.
            </p>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#251913] mb-1">
                Cancellation Reason
              </label>
              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                rows={3}
                placeholder="Explain why admin is cancelling this booking…"
                className="w-full rounded-xl border border-[#e0c0b1]/40 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#f97316]/30"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-[#251913] cursor-pointer">
              <input
                type="checkbox"
                checked={enqueueRefund}
                onChange={(e) => setEnqueueRefund(e.target.checked)}
                className="rounded border-[#e0c0b1]"
              />
              Enqueue Razorpay refund if booking is PAID
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setCancellingBooking(null)}
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#8c7164] border border-[#e0c0b1]/30 hover:bg-[#251913]/5"
              >
                Close
              </button>
              <button
                onClick={handleConfirmCancel}
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
              >
                {submitting ? 'Cancelling…' : 'Confirm Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
