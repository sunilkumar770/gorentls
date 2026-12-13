// src/app/(protected)/admin/components/ReviewsTab.tsx
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Star, ShieldAlert, Check, EyeOff, Archive, Loader2, MessageSquare } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { moderateReview } from '@/services/reviews';
import { useDebouncedRealtime } from '@/hooks/useDebouncedRealtime';
import { Pagination } from './shared';
import { toast } from 'react-hot-toast';

const PAGE_SIZE = 20;

interface ReviewWithDetails {
  id: string;
  booking_id: string;
  reviewer_id: string;
  reviewee_id: string;
  rating: number;
  review_text: string;
  comment?: string;
  moderation_status: 'APPROVED' | 'PENDING_REVIEW' | 'DISPUTED' | 'HIDDEN' | 'ARCHIVED' | 'REJECTED';
  dispute_reason?: string;
  disputed_at?: string;
  created_at: string;
  reviewer: { id: string; full_name: string; email: string } | null;
  reviewee: { id: string; full_name: string; email: string } | null;
}

export default function ReviewsTab() {
  const [reviews, setReviews] = useState<ReviewWithDetails[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [filter, setFilter] = useState<'ALL' | 'DISPUTED' | 'PENDING_REVIEW' | 'APPROVED' | 'HIDDEN_ARCHIVED'>('ALL');
  const [page, setPage] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(0);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const fetchReviews = useCallback(async () => {
    try {
      setLoading(true);
      const from = page * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;

      let query = supabase
        .from('reviews')
        .select(
          `
          *,
          reviewer:users!reviews_reviewer_id_fkey(id, full_name, email),
          reviewee:users!reviews_reviewee_id_fkey(id, full_name, email)
        `,
          { count: 'exact' }
        )
        .order('created_at', { ascending: false })
        .range(from, to);

      if (filter === 'DISPUTED' || filter === 'PENDING_REVIEW' || filter === 'APPROVED') {
        query = query.eq('moderation_status', filter);
      } else if (filter === 'HIDDEN_ARCHIVED') {
        query = query.in('moderation_status', ['HIDDEN', 'ARCHIVED', 'REJECTED']);
      }

      const { data, count, error } = await query;

      if (error) throw error;
      setReviews((data || []) as ReviewWithDetails[]);
      const total = count || 0;
      setTotalCount(total);
      setTotalPages(Math.ceil(total / PAGE_SIZE));
    } catch (err: any) {
      console.error('[ReviewsTab] Error loading reviews:', err);
      toast.error('Failed to load reviews.');
    } finally {
      setLoading(false);
    }
  }, [page, filter]);

  useEffect(() => {
    fetchReviews();
  }, [fetchReviews]);

  useDebouncedRealtime('realtime:reviews_tab', [{ table: 'reviews' }], fetchReviews);

  const handleFilterChange = (next: typeof filter) => {
    setPage(0);
    setFilter(next);
  };

  const handleModerate = async (reviewId: string, status: 'APPROVED' | 'HIDDEN' | 'ARCHIVED' | 'REJECTED') => {
    try {
      setSubmittingId(reviewId);
      await moderateReview(reviewId, status);
      toast.success(`Review ${status.toLowerCase()} successfully.`);
      setReviews(prev => prev.map(r => r.id === reviewId ? { ...r, moderation_status: status } : r));
    } catch (err: any) {
      console.error('[ReviewsTab] Error moderating review:', err);
      toast.error(err.message || 'Moderation action failed.');
    } finally {
      setSubmittingId(null);
    }
  };

  const filteredReviews = reviews;

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-4">
        <Loader2 className="w-8 h-8 border-b-2 border-[#f97316] animate-spin text-[#f97316]" />
        <p className="text-xs font-semibold text-[#8c7164] uppercase tracking-wider">Loading reviews feed...</p>
      </div>
    );
  }

  const STATUS_BADGES: Record<string, string> = {
    APPROVED: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
    DISPUTED: 'bg-rose-100 text-rose-800 border border-rose-300 font-extrabold',
    PENDING_REVIEW: 'bg-amber-50 text-amber-700 border border-amber-200',
    HIDDEN: 'bg-slate-100 text-slate-700 border border-slate-200',
    ARCHIVED: 'bg-rose-50 text-rose-700 border border-rose-200',
    REJECTED: 'bg-red-100 text-red-800 border border-red-200',
  };

  return (
    <div className="space-y-6">
      
      {/* Header Stats */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-surface-lowest dark:bg-slate-900 border border-border-subtle p-6 rounded-3xl">
        <div>
          <h2 className="text-lg font-bold text-[#251913] dark:text-white">Review Moderation Center</h2>
          <p className="text-xs text-[#8c7164] font-medium mt-0.5">Manage renter and owner reviews and enforce safety policies.</p>
        </div>
        <div className="flex gap-4">
          <div className="text-center bg-rose-500/10 px-4 py-2.5 rounded-2xl min-w-[80px]">
            <p className="text-xl font-black text-rose-600">
              {reviews.filter(r => r.moderation_status === 'DISPUTED').length}
            </p>
            <p className="text-[10px] text-rose-700 font-bold uppercase tracking-wider">Disputed</p>
          </div>
          <div className="text-center bg-[#251913]/5 dark:bg-slate-800/40 px-4 py-2.5 rounded-2xl min-w-[80px]">
            <p className="text-xl font-black text-[#251913] dark:text-white">{totalCount}</p>
            <p className="text-[10px] text-[#8c7164] font-bold uppercase tracking-wider">Total</p>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap gap-2">
        {(['ALL', 'DISPUTED', 'PENDING_REVIEW', 'APPROVED', 'HIDDEN_ARCHIVED'] as const).map(f => (
          <button
            key={f}
            onClick={() => handleFilterChange(f)}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all ${
              filter === f
                ? 'bg-[#f97316] text-white shadow-ambient'
                : 'bg-surface-lowest dark:bg-slate-900 text-[#8c7164] hover:text-[#251913] hover:bg-[#251913]/5 border border-border-subtle'
            }`}
          >
            {f === 'ALL' && 'All'}
            {f === 'DISPUTED' && '🚨 Owner Disputed'}
            {f === 'PENDING_REVIEW' && 'Pending Approval'}
            {f === 'APPROVED' && 'Approved'}
            {f === 'HIDDEN_ARCHIVED' && 'Hidden & Archived'}
          </button>
        ))}
      </div>

      {/* Reviews Moderator List */}
      {filteredReviews.length === 0 ? (
        <div className="bg-surface-lowest dark:bg-slate-900 border border-border-subtle rounded-3xl py-16 text-center">
          <MessageSquare className="w-10 h-10 text-text-muted mx-auto mb-4" strokeWidth={1} />
          <h3 className="text-base font-bold text-text-primary dark:text-white mb-1">No reviews found</h3>
          <p className="text-xs text-text-secondary dark:text-slate-400 font-medium">There are no reviews matching the selected filter.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredReviews.map((rev) => (
            <div
              key={rev.id}
              className="bg-surface-lowest dark:bg-slate-900 border border-border-subtle rounded-3xl p-6 flex flex-col md:flex-row justify-between gap-6 hover:shadow-md transition-shadow"
            >
              <div className="space-y-4 flex-1">
                {/* Header info */}
                <div className="flex flex-wrap items-center gap-3">
                  <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider ${STATUS_BADGES[rev.moderation_status]}`}>
                    {rev.moderation_status.replace('_', ' ')}
                  </span>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={`h-4.5 w-4.5 ${
                          star <= rev.rating ? 'fill-trust-gold text-trust-gold' : 'text-border-subtle dark:text-slate-800'
                        }`}
                        strokeWidth={2}
                      />
                    ))}
                  </div>
                  <span className="text-xs text-text-muted dark:text-slate-500 font-medium">
                    {new Date(rev.created_at).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </span>
                </div>

                {/* Review Text */}
                <p className="text-sm font-semibold text-text-primary dark:text-slate-300 bg-surface-subtle dark:bg-slate-800/40 p-4 rounded-2xl border border-border-subtle/10 dark:border-slate-800/20 italic">
                  "{rev.review_text || rev.comment}"
                </p>

                {/* Owner Dispute Reason Callout */}
                {rev.dispute_reason && (
                  <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 p-3.5 rounded-2xl text-xs">
                    <p className="font-bold text-rose-700 dark:text-rose-400 flex items-center gap-1.5 mb-1">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      Owner Dispute Reason ({rev.disputed_at ? new Date(rev.disputed_at).toLocaleDateString('en-IN') : 'Recent'})
                    </p>
                    <p className="text-rose-900 dark:text-rose-200 font-medium">{rev.dispute_reason}</p>
                  </div>
                )}

                {/* Review details */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="bg-surface-subtle dark:bg-slate-800/20 px-4 py-3 rounded-2xl">
                    <p className="text-[10px] text-text-muted uppercase tracking-wider font-bold mb-0.5">Reviewer (Renter)</p>
                    <p className="font-bold text-text-primary dark:text-white">{rev.reviewer?.full_name ?? '—'}</p>
                    <p className="text-text-secondary dark:text-slate-400 font-semibold mt-0.5">{rev.reviewer?.email ?? '—'}</p>
                  </div>
                  <div className="bg-surface-subtle dark:bg-slate-800/20 px-4 py-3 rounded-2xl">
                    <p className="text-[10px] text-text-muted uppercase tracking-wider font-bold mb-0.5">Reviewee (Owner)</p>
                    <p className="font-bold text-text-primary dark:text-white">{rev.reviewee?.full_name ?? '—'}</p>
                    <p className="text-text-secondary dark:text-slate-400 font-semibold mt-0.5">{rev.reviewee?.email ?? '—'}</p>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex md:flex-col justify-end gap-2 shrink-0 self-end md:self-center">
                {rev.moderation_status !== 'APPROVED' && (
                  <button
                    onClick={() => handleModerate(rev.id, 'APPROVED')}
                    disabled={submittingId !== null}
                    className="flex items-center justify-center gap-1.5 h-10 px-4 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all active:scale-95 shadow-sm"
                  >
                    <Check className="w-3.5 h-3.5" /> Approve
                  </button>
                )}
                {rev.moderation_status !== 'HIDDEN' && (
                  <button
                    onClick={() => handleModerate(rev.id, 'HIDDEN')}
                    disabled={submittingId !== null}
                    className="flex items-center justify-center gap-1.5 h-10 px-4 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all active:scale-95"
                  >
                    <EyeOff className="w-3.5 h-3.5" /> Hide
                  </button>
                )}
                {rev.moderation_status !== 'ARCHIVED' && (
                  <button
                    onClick={() => handleModerate(rev.id, 'ARCHIVED')}
                    disabled={submittingId !== null}
                    className="flex items-center justify-center gap-1.5 h-10 px-4 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all active:scale-95"
                  >
                    <Archive className="w-3.5 h-3.5" /> Archive
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Pagination
        page={page}
        totalPages={totalPages}
        onPrev={() => setPage((p) => Math.max(0, p - 1))}
        onNext={() => setPage((p) => p + 1)}
      />

    </div>
  );
}
