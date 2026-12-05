// src/components/listing/ListingReviewsFeed.tsx
'use client';

import { useState, useEffect, useCallback } from 'react';
import { Star, ShieldCheck, Loader2 } from 'lucide-react';
import { getListingReviews, getReviewSummary, ReviewResponse } from '@/services/reviews';
import { supabase } from '@/lib/supabase';

interface ListingReviewsFeedProps {
  listingId: string;
  reviews?: ReviewResponse[];
  isLoading?: boolean;
}

export default function ListingReviewsFeed({ 
  listingId,
  reviews: propReviews,
  isLoading: propIsLoading
}: ListingReviewsFeedProps) {
  const [localReviews, setLocalReviews] = useState<ReviewResponse[]>([]);
  const [localIsLoading, setLocalIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const reviews = propReviews !== undefined ? propReviews : localReviews;
  const isLoading = propIsLoading !== undefined ? propIsLoading : localIsLoading;

  const fetchReviews = useCallback(async () => {
    if (propReviews !== undefined) return;
    try {
      const data = await getListingReviews(listingId);
      // Filter for approved reviews in client for absolute safety
      setLocalReviews(data.filter(r => r.moderationStatus === 'APPROVED'));
    } catch (err: any) {
      console.error('[ListingReviewsFeed] Error fetching reviews:', err);
      setError('Failed to load reviews.');
    } finally {
      setLocalIsLoading(false);
    }
  }, [listingId, propReviews]);

  useEffect(() => {
    if (propReviews !== undefined) return;
    fetchReviews();

    // Enable realtime listening to refresh review feed instantly
    const channel = supabase
      .channel(`listing-reviews-${listingId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'reviews'
      }, () => {
        fetchReviews();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [listingId, fetchReviews, propReviews]);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center p-12 bg-surface-lowest dark:bg-slate-900 border border-border-subtle/50 dark:border-slate-800 rounded-[2rem] h-48 shadow-[0px_4px_25px_rgba(11,28,48,0.02)]">
        <Loader2 className="h-6 w-6 animate-spin text-brand-primary" />
        <span className="text-xs text-text-secondary dark:text-slate-400 mt-2 font-medium">Loading reviews...</span>
      </div>
    );
  }

  const summary = getReviewSummary(reviews);

  return (
    <div className="bg-surface-lowest dark:bg-slate-900 border border-border-subtle/50 dark:border-slate-800 rounded-[2rem] p-6 sm:p-8 shadow-[0px_4px_25px_rgba(11,28,48,0.02)] space-y-8">
      <div>
        <h2 className="text-headline-md font-bold text-text-primary dark:text-white flex items-center gap-2">
          Ratings &amp; Reviews
        </h2>
        <p className="text-xs text-text-secondary dark:text-slate-400 mt-0.5">
          Real feedback from verified transactions in the GoRentls community.
        </p>
      </div>

      {reviews.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <div className="text-4xl mb-3">⭐</div>
          <h3 className="font-bold text-text-primary dark:text-white text-base">No reviews yet</h3>
          <p className="text-xs text-text-secondary dark:text-slate-400 mt-1 max-w-xs leading-relaxed font-medium">
            Be the first to leave a review after your rental booking is completed!
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
          
          {/* Summary section */}
          <div className="md:col-span-4 flex flex-col items-center md:items-start justify-center md:justify-start gap-4">
            <div className="text-center md:text-left">
              <span className="text-6xl font-black text-text-primary dark:text-white leading-none">
                {summary.averageRating.toFixed(1)}
              </span>
              <span className="text-text-muted dark:text-slate-500 font-bold text-lg">/5.0</span>
            </div>
            
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  className={`h-5 w-5 ${
                    star <= Math.round(summary.averageRating)
                      ? 'fill-trust-gold text-trust-gold'
                      : 'text-border-subtle dark:text-slate-700'
                  }`}
                  strokeWidth={2}
                />
              ))}
            </div>

            <p className="text-xs font-bold text-text-secondary dark:text-slate-400">
              Based on {summary.totalCount} verified review{summary.totalCount > 1 ? 's' : ''}
            </p>
          </div>

          {/* Distribution bar chart */}
          <div className="md:col-span-8 space-y-2.5">
            {[5, 4, 3, 2, 1].map((ratingVal) => {
              const count = summary.ratingDistribution[ratingVal] || 0;
              const percentage = summary.totalCount > 0 ? (count / summary.totalCount) * 100 : 0;
              return (
                <div key={ratingVal} className="flex items-center gap-3 text-xs font-semibold text-text-secondary dark:text-slate-400">
                  <span className="w-3 text-right">{ratingVal}</span>
                  <Star className="h-3.5 w-3.5 fill-trust-gold text-trust-gold shrink-0" />
                  <div className="flex-1 h-2 bg-surface-subtle dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-trust-gold rounded-full transition-all duration-500"
                      style={{ width: `${percentage}%` }}
                    />
                  </div>
                  <span className="w-8 text-right text-text-muted dark:text-slate-500">{count}</span>
                </div>
              );
            })}
          </div>

          {/* Reviews list feed */}
          <div className="md:col-span-12 pt-6 border-t border-border-subtle/40 dark:border-slate-800/40 space-y-6">
            {reviews.map((rev) => (
              <div
                key={rev.id}
                className="p-5 rounded-2xl bg-surface-subtle dark:bg-slate-800/40 border border-border-subtle/10 dark:border-slate-800/20 space-y-3"
              >
                <div className="flex justify-between items-start">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-text-primary dark:text-white text-sm">
                        {rev.reviewerName}
                      </span>
                      <span className="flex items-center gap-0.5 px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/10 text-emerald-700 dark:text-emerald-400 text-[10px] font-bold rounded-full">
                        <ShieldCheck className="h-3 w-3 shrink-0" />
                        Verified Renter
                      </span>
                    </div>
                    <span className="text-[10px] text-text-muted dark:text-slate-500 font-medium">
                      {new Date(rev.createdAt).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        timeZone: 'Asia/Kolkata',
                      })}
                    </span>
                  </div>

                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={`h-3.5 w-3.5 ${
                          star <= rev.rating
                            ? 'fill-trust-gold text-trust-gold'
                            : 'text-border-subtle dark:text-slate-700'
                        }`}
                        strokeWidth={2}
                      />
                    ))}
                  </div>
                </div>

                <p className="text-sm font-medium text-text-secondary dark:text-slate-300 leading-relaxed">
                  {rev.reviewText}
                </p>
              </div>
            ))}
          </div>

        </div>
      )}
    </div>
  );
}
