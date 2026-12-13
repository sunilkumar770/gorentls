// src/app/(protected)/admin/components/EnquiriesTab.tsx
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { updateBookingEnquiryStatusAction } from '@/app/actions/admin';
import { StatusBadge, Pagination, Th, Td, Loader, TableWrap } from './shared';
import { useDebouncedRealtime } from '@/hooks/useDebouncedRealtime';
import toast from 'react-hot-toast';

const PAGE_SIZE = 20;
const STATUS_FILTERS = ['ALL', 'PENDING', 'CONTACTED', 'CONVERTED', 'REJECTED'] as const;
const ENQUIRY_STATUSES = ['PENDING', 'CONTACTED', 'CONVERTED', 'REJECTED'] as const;
type EnquiryStatusFilter = (typeof STATUS_FILTERS)[number];
type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];

interface AdminEnquiryRow {
  id: string;
  listing_id: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  start_date: string;
  end_date: string;
  pickup_city: string;
  notes: string | null;
  consent_dpdp: boolean;
  consent_timestamp: string;
  status: EnquiryStatus;
  created_at: string;
  listing?: {
    id: string;
    title: string | null;
    city: string | null;
  } | null;
}

export default function EnquiriesTab() {
  const [enquiries, setEnquiries] = useState<AdminEnquiryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [statusFilter, setStatusFilter] = useState<EnquiryStatusFilter>('ALL');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const from = page * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;

      let query = supabase
        .from('booking_enquiries')
        .select(
          `
          *,
          listing:listings(id, title, city)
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

      setEnquiries((data || []) as AdminEnquiryRow[]);
      setTotalPages(Math.ceil((count || 0) / PAGE_SIZE));
    } catch (e) {
      console.error('[EnquiriesTab] Failed to load enquiries:', e);
      toast.error('Failed to load enquiries.');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  useDebouncedRealtime('realtime:enquiries_tab', [{ table: 'booking_enquiries' }], load);

  const handleStatusChange = async (enquiryId: string, nextStatus: EnquiryStatus) => {
    setUpdatingId(enquiryId);
    try {
      const res = await updateBookingEnquiryStatusAction(enquiryId, nextStatus);
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success(`Enquiry marked as ${nextStatus}.`);
        setEnquiries((prev) =>
          prev.map((row) => (row.id === enquiryId ? { ...row, status: nextStatus } : row))
        );
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update enquiry status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const fmt = (d: string) =>
    d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

  if (loading && enquiries.length === 0) return <Loader label="enquiries" />;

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
            {s}
          </button>
        ))}
      </div>

      <TableWrap>
        <thead className="bg-[#251913]/[0.04]">
          <tr>
            <Th>Customer</Th>
            <Th>Vehicle & City</Th>
            <Th>Requested Dates</Th>
            <Th>DPDP Consent</Th>
            <Th>Status</Th>
            <Th>Update</Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#251913]/5">
          {enquiries.length === 0 && (
            <tr>
              <td colSpan={6} className="px-4 py-12 text-center text-[#8c7164]">
                No booking enquiries found.
              </td>
            </tr>
          )}
          {enquiries.map((e) => (
            <tr key={e.id} className="hover:bg-[#251913]/[0.02] transition-colors">
              <Td>
                <span className="font-semibold text-[#251913] block">{e.customer_name}</span>
                <span className="text-xs text-[#8c7164] block">{e.customer_phone}</span>
                {e.customer_email && (
                  <span className="text-[11px] text-[#8c7164] block">{e.customer_email}</span>
                )}
              </Td>
              <Td>
                <span className="font-medium text-[#251913] block max-w-[160px] truncate">
                  {e.listing?.title || e.listing_id.slice(0, 8)}
                </span>
                <span className="text-xs text-[#8c7164]">{e.pickup_city}</span>
                {e.notes && (
                  <span className="text-[11px] text-[#8c7164] block truncate max-w-[200px]" title={e.notes}>
                    {e.notes}
                  </span>
                )}
              </Td>
              <Td>
                <span className="text-xs text-[#8c7164] block">{fmt(e.start_date)}</span>
                <span className="text-xs text-[#8c7164] block">→ {fmt(e.end_date)}</span>
              </Td>
              <Td>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    e.consent_dpdp ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                  }`}
                >
                  {e.consent_dpdp ? 'Consented' : 'No Consent'}
                </span>
                <span className="block text-[10px] text-[#8c7164] mt-1">
                  {fmt(e.consent_timestamp)}
                </span>
              </Td>
              <Td><StatusBadge status={e.status} /></Td>
              <Td>
                <select
                  value={e.status}
                  disabled={updatingId === e.id}
                  onChange={(ev) => handleStatusChange(e.id, ev.target.value as EnquiryStatus)}
                  className="rounded-lg border border-[#e0c0b1]/40 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#251913] disabled:opacity-50"
                >
                  {ENQUIRY_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </Td>
            </tr>
          ))}
        </tbody>
      </TableWrap>

      <Pagination
        page={page}
        totalPages={totalPages}
        onPrev={() => setPage((p) => Math.max(0, p - 1))}
        onNext={() => setPage((p) => p + 1)}
      />
    </div>
  );
}
