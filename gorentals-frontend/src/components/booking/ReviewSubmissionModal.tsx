// src/components/booking/ReviewSubmissionModal.tsx
'use client';

import { useState } from 'react';
import { Star, Loader2, X } from 'lucide-react';
import { submitReview } from '@/services/reviews';
import { toast } from 'react-hot-toast';

interface ReviewSubmissionModalProps {
  isOpen: boolean;
  onClose: () => void;
  bookingId: string;
  listingTitle: string;
  onSuccess: () => void;
}

export default function ReviewSubmissionModal({
  isOpen,
  onClose,
  bookingId,
  listingTitle,
  onSuccess,
}: ReviewSubmissionModalProps) {
  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [reviewText, setReviewText] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reviewText.trim().length < 10) {
      setError('Review text must be at least 10 characters long.');
      return;
    }
    
    setError(null);
    setIsSubmitting(true);
    
    try {
      await submitReview(bookingId, rating, reviewText);
      toast.success('Thank you! Your review has been submitted.');
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('[ReviewSubmission] Error submitting review:', err);
      setError(err.message || 'Failed to submit review. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4">
      {/* Glassmorphic Backdrop */}
      <div 
        className="absolute inset-0 bg-[#0b1c30]/40 backdrop-blur-md transition-opacity duration-300"
        onClick={isSubmitting ? undefined : onClose}
      />
      
      {/* Modal Container */}
      <div className="relative bg-surface-lowest dark:bg-slate-900 border border-border-subtle/50 dark:border-slate-800 rounded-[2.5rem] w-full max-w-lg p-8 shadow-[0px_24px_64px_rgba(11,28,48,0.12)] animate-in fade-in zoom-in-95 duration-200 z-10">
        
        {/* Close Button */}
        <button
          onClick={onClose}
          disabled={isSubmitting}
          className="absolute top-6 right-6 p-2 rounded-full hover:bg-surface-subtle dark:hover:bg-slate-800 text-text-muted hover:text-text-primary transition-colors disabled:opacity-30"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Modal Header */}
        <div className="space-y-2 mb-6">
          <span className="text-[10px] font-black tracking-widest text-brand-primary uppercase">
            Share Your Experience
          </span>
          <h3 className="text-2xl font-extrabold text-text-primary dark:text-white leading-tight">
            Rate {listingTitle}
          </h3>
          <p className="text-xs text-text-secondary dark:text-slate-400">
            Your review helps owners improve and keeps the GoRentls community safe.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Rating Stars Row */}
          <div className="flex flex-col items-center justify-center p-6 bg-surface-subtle dark:bg-slate-800/40 rounded-3xl border border-border-subtle/20 dark:border-slate-800/20">
            <span className="text-[11px] font-bold text-text-tertiary uppercase tracking-wider mb-2">
              Select Rating
            </span>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => {
                const isHighlighted = hoverRating !== null ? star <= hoverRating : star <= rating;
                return (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    onMouseEnter={() => setHoverRating(star)}
                    onMouseLeave={() => setHoverRating(null)}
                    disabled={isSubmitting}
                    className="p-1 transition-transform duration-150 hover:scale-125 focus:outline-none disabled:pointer-events-none"
                  >
                    <Star
                      className={`h-9 w-9 transition-colors duration-200 ${
                        isHighlighted
                          ? 'fill-trust-gold text-trust-gold'
                          : 'text-border-subtle dark:text-slate-700'
                      }`}
                      strokeWidth={1.5}
                    />
                  </button>
                );
              })}
            </div>
            <span className="text-xs font-bold text-trust-gold mt-3 h-4">
              {rating === 5 && '😍 Perfect experience!'}
              {rating === 4 && '😊 Great experience'}
              {rating === 3 && '😐 Average experience'}
              {rating === 2 && '🙁 Below expectations'}
              {rating === 1 && '🤢 Bad experience / Issue occurred'}
            </span>
          </div>

          {/* Review Text Input */}
          <div className="space-y-2">
            <div className="flex justify-between items-center text-xs font-bold text-text-tertiary">
              <label htmlFor="review-text" className="uppercase tracking-wider">
                Review Text
              </label>
              <span className={reviewText.trim().length >= 10 ? 'text-emerald-600' : 'text-rose-500'}>
                {reviewText.trim().length} chars (min 10)
              </span>
            </div>
            <textarea
              id="review-text"
              rows={4}
              value={reviewText}
              onChange={(e) => setReviewText(e.target.value)}
              disabled={isSubmitting}
              required
              placeholder="Tell us about the condition of the vehicle, cleanliness, driver punctuality, and overall handover experience..."
              className="w-full rounded-2xl border border-border-subtle dark:border-slate-800 bg-surface-lowest dark:bg-slate-900 px-4 py-3.5 text-sm font-medium text-text-primary dark:text-white placeholder:text-text-muted focus:border-brand-primary focus:ring-1 focus:ring-brand-primary outline-none transition-all disabled:opacity-50 resize-none"
            />
          </div>

          {/* Error Banner */}
          {error && (
            <div className="p-4 bg-rose-50 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400 text-xs font-semibold rounded-2xl border border-rose-100 dark:border-rose-900/10">
              ⚠️ {error}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="flex-1 h-12 rounded-full border border-border-subtle dark:border-slate-800 text-sm font-bold text-text-secondary hover:bg-surface-subtle dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || reviewText.trim().length < 10}
              className="flex-1 h-12 rounded-full bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white text-sm font-bold transition-all shadow-md shadow-brand-600/10 active:scale-98 flex items-center justify-center gap-2"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Submitting...
                </>
              ) : (
                'Submit Review'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
