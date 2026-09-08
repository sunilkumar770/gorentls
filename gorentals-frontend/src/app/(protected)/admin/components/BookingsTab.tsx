// src/app/(protected)/admin/components/BookingsTab.tsx
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { adminService, type AdminBooking } from '@/services/admin';
import { formatCurrency } from '@/lib/utils';
import { StatusBadge, Pagination, Th, Td, Loader, TableWrap } from './shared';
import { supabase } from '@/lib/supabase';

export default function BookingsTab() {
  const [bookings, setBookings] = useState<AdminBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await adminService.getAllBookings(page);
      setBookings(d.content);
      setTotalPages(d.totalPages);
    } catch (e) { 
      console.error(e); 
    } finally { 
      setLoading(false); 
    }
  }, [page]);

  useEffect(() => { load(); }, [load]);

  const loadRef = React.useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);

  useEffect(() => {
    const channel = supabase
      .channel('realtime:bookings_tab')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bookings' },
        () => { loadRef.current(); }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const fmt = (d: string) =>
    d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

  if (loading) return <Loader label="bookings" />;

  return (
    <div>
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
          </tr>
        </thead>
        <tbody className="divide-y divide-[#251913]/5">
          {bookings.length === 0 && (
            <tr>
              <td colSpan={7} className="px-4 py-12 text-center text-[#8c7164]">
                No bookings found.
              </td>
            </tr>
          )}
          {bookings.map(b => (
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
            </tr>
          ))}
        </tbody>
      </TableWrap>
      <Pagination page={page} totalPages={totalPages}
        onPrev={() => setPage(p => p - 1)} onNext={() => setPage(p => p + 1)} />
    </div>
  );
}
