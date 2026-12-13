// src/services/reviews.ts
import { supabase } from '@/lib/supabase';

export interface ReviewResponse {
  id: string;
  bookingId: string;
  reviewerId: string;
  reviewerName: string;
  revieweeId: string;
  revieweeName: string;
  rating: number;
  reviewText: string;
  moderationStatus: 'APPROVED' | 'PENDING_REVIEW' | 'REJECTED' | 'FLAGGED' | 'HIDDEN' | 'ARCHIVED';
  createdAt: string;
}

export interface Review {
  id: string;
  listing_id: string;
  reviewer_id: string;
  booking_id: string | null;
  rating: number;
  comment: string;
  created_at: string;
  reviewer?: {
    id: string;
    full_name: string;
  };
  listing?: {
    title: string;
  };
}

export interface TrustScoreResponse {
  userId: string;
  averageRating: number | null;
  totalReviews: number;
  completionRate: number | null;
  cancellationRate: number | null;
  disputeRate: number | null;
  reputationScore: number | null;
  updatedAt: string;
  responseRate?: number | null;
  lastBookingDate?: string | null;
  verificationLevel?: string | null;
}

export interface ReviewSummary {
  averageRating: number;
  totalCount: number;
  ratingDistribution: Record<number, number>;
}

export interface RealOwnerRatingSummary {
  averageRating: number | null;
  totalReviews: number;
  label: string;
  ratingSource?: 'PLATFORM' | 'GOOGLE' | 'NONE';
  googleRating?: number | null;
  googleReviewCount?: number | null;
  platformReviewCount?: number;
  platformAvgRating?: number | null;
}

export const submitReview = submitCompletedBookingReview;

/**
 * Submit a review for a completed booking
 * Restricts review submission strictly to renters who completed that specific rental.
 */
export async function submitCompletedBookingReview(
  bookingId: string,
  rating: number,
  comment: string
): Promise<ReviewResponse> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('User must be authenticated to submit reviews.');
  }

  // Fetch booking details and validate completion status
  const { data: booking, error: bookingError } = await supabase
    .from('bookings')
    .select('id, renter_id, status, listing_id, listing:listings(owner_id)')
    .eq('id', bookingId)
    .single();

  if (bookingError || !booking) {
    throw new Error('Failed to find booking details for review validation.');
  }

  if (booking.renter_id !== user.id) {
    throw new Error('Only the renter who completed this booking can leave a review.');
  }

  if (booking.status !== 'COMPLETED') {
    throw new Error('Only renters with a completed booking can leave a review.');
  }

  const ownerId = (booking.listing as any)?.owner_id;
  const listingId = booking.listing_id;

  // Check for duplicate review
  const { data: existingReview } = await supabase
    .from('reviews')
    .select('id')
    .eq('booking_id', bookingId)
    .maybeSingle();

  if (existingReview) {
    throw new Error('You have already submitted a review for this completed rental.');
  }

  // Insert review
  const reviewContent = comment || '';
  const { data: review, error: insertError } = await supabase
    .from('reviews')
    .insert({
      booking_id: bookingId,
      listing_id: listingId,
      owner_id: ownerId,
      reviewer_id: user.id,
      reviewee_id: ownerId,
      rating,
      comment: reviewContent,
      review_text: reviewContent,
      moderation_status: 'APPROVED'
    })
    .select()
    .single();

  if (insertError || !review) {
    throw new Error(insertError?.message || 'Failed to submit review.');
  }

  return {
    id: review.id,
    bookingId: review.booking_id,
    reviewerId: review.reviewer_id,
    reviewerName: user.user_metadata?.full_name || user.email || 'Verified Renter',
    revieweeId: ownerId,
    revieweeName: 'Store Owner',
    rating: review.rating,
    reviewText: review.review_text || review.comment || '',
    moderationStatus: review.moderation_status,
    createdAt: review.created_at,
  };
}

/**
 * Flag / Dispute a review (for store owners)
 */
export async function disputeReview(reviewId: string, disputeReason: string): Promise<boolean> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('User must be authenticated to dispute reviews.');
  }

  const { error } = await supabase
    .from('reviews')
    .update({
      moderation_status: 'PENDING_REVIEW'
    })
    .eq('id', reviewId);

  if (error) {
    throw new Error(error.message || 'Failed to flag review for dispute.');
  }

  return true;
}

/**
 * Calculates Two-Phase rating & review summary for an owner:
 * - Phase 1: If platform reviews count === 0, show Google rating (if provided via KYC) labeled "via Google Maps".
 * - Phase 2: If platform reviews count >= 1, permanently switch to GoRentls platform reviews and hide Google rating.
 */
export async function getOwnerRenterRatingSummary(ownerId: string): Promise<RealOwnerRatingSummary> {
  try {
    const { data: platformReviews, error: reviewsError } = await supabase
      .from('reviews')
      .select('rating')
      .eq('reviewee_id', ownerId)
      .eq('moderation_status', 'APPROVED');

    const platformReviewCount = platformReviews?.length || 0;

    // PHASE 2: Owner has at least 1 platform review -> 100% GoRentls Platform Rating
    if (platformReviewCount >= 1 && platformReviews) {
      const sum = platformReviews.reduce((acc, curr) => acc + (curr.rating || 0), 0);
      const platformAvgRating = Math.round((sum / platformReviewCount) * 10) / 10;

      return {
        averageRating: platformAvgRating,
        totalReviews: platformReviewCount,
        ratingSource: 'PLATFORM',
        label: `${platformAvgRating.toFixed(1)} ★ (${platformReviewCount} review${platformReviewCount > 1 ? 's' : ''})`,
        platformReviewCount,
        platformAvgRating,
      };
    }

    // PHASE 1: Owner is brand new on platform (0 platform reviews) -> Check for Google Maps seed rating via secure public view
    const { data: kycData } = await supabase
      .from('store_public_ratings')
      .select('google_rating, google_review_count')
      .eq('user_id', ownerId)
      .maybeSingle();

    if (kycData?.google_rating && Number(kycData.google_rating) > 0) {
      const gRating = Math.round(Number(kycData.google_rating) * 10) / 10;
      const gCount = Number(kycData.google_review_count || 0);

      return {
        averageRating: gRating,
        totalReviews: gCount,
        ratingSource: 'GOOGLE',
        label: `★ ${gRating.toFixed(1)} (${gCount} Google reviews) — via Google Maps`,
        googleRating: gRating,
        googleReviewCount: gCount,
        platformReviewCount: 0,
        platformAvgRating: null,
      };
    }

    // PHASE 1 Fallback: 0 platform reviews & no Google rating
    return {
      averageRating: null,
      totalReviews: 0,
      ratingSource: 'NONE',
      label: 'New Owner — no reviews yet',
      platformReviewCount: 0,
      platformAvgRating: null,
    };
  } catch (err) {
    console.error('[reviews] getOwnerRenterRatingSummary failed:', err);
    return {
      averageRating: null,
      totalReviews: 0,
      ratingSource: 'NONE',
      label: 'New Owner — no reviews yet',
      platformReviewCount: 0,
      platformAvgRating: null,
    };
  }
}

export async function getListingReviews(listingId: string): Promise<ReviewResponse[]> {
  try {
    const { data: rpcData, error: rpcErr } = await supabase.rpc('get_public_reviews', {
      p_listing_id: listingId,
      p_owner_id: null,
      p_rating_filter: null,
      p_min_rating: null,
      p_limit: 50,
      p_offset: 0,
    });

    if (!rpcErr && Array.isArray(rpcData)) {
      return rpcData.map((r: any) => ({
        id: r.id,
        bookingId: r.booking_id,
        reviewerId: r.reviewer_id,
        reviewerName: r.reviewer_name || 'Verified Renter',
        revieweeId: r.reviewee_id,
        revieweeName: r.reviewee_name || 'Verified Owner',
        rating: Number(r.rating),
        reviewText: r.review_text || r.comment || '',
        moderationStatus: r.moderation_status as any,
        createdAt: r.created_at,
      }));
    }
  } catch {
    // Fallback below
  }

  // Fallback for direct DB queries when authenticated
  const { data: reviewsData, error } = await supabase
    .from('reviews')
    .select(`
      id, booking_id, reviewer_id, reviewee_id, rating, comment, review_text, moderation_status, created_at,
      bookings!inner(listing_id)
    `)
    .eq('bookings.listing_id', listingId)
    .eq('moderation_status', 'APPROVED');

  if (error || !reviewsData) {
    return [];
  }

  const userIds = Array.from(new Set([
    ...reviewsData.map(r => r.reviewer_id),
    ...reviewsData.map(r => r.reviewee_id)
  ]));

  const { data: usersData } = await supabase
    .from('users_public')
    .select('id, full_name')
    .in('id', userIds)
    .then((res) => (res.error ? { data: [] } : res));

  const nameMap = new Map((usersData || []).map((u: any) => [u.id, u.full_name]));

  return reviewsData.map((r: any) => ({
    id: r.id,
    bookingId: r.booking_id,
    reviewerId: r.reviewer_id,
    reviewerName: nameMap.get(r.reviewer_id) || 'Verified Renter',
    revieweeId: r.reviewee_id,
    revieweeName: nameMap.get(r.reviewee_id) || 'Verified Owner',
    rating: r.rating,
    reviewText: r.review_text || r.comment || '',
    moderationStatus: r.moderation_status as any,
    createdAt: r.created_at,
  }));
}

/**
 * Fetch reviews for a specific listing with optional pagination and rating filter (for new UI)
 */
export async function getListingReviewsPaginated(
  listingId: string, 
  page = 1, 
  limit = 5, 
  ratingFilter: number | null = null
): Promise<{ reviews: Review[]; totalCount: number }> {
  try {
    const start = (page - 1) * limit;
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_public_reviews', {
        p_listing_id: listingId,
        p_owner_id: null,
        p_rating_filter: ratingFilter,
        p_min_rating: null,
        p_limit: limit,
        p_offset: start,
      });

      if (!rpcErr && Array.isArray(rpcData)) {
        const totalCount = rpcData.length > 0 ? Number(rpcData[0].total_count || rpcData.length) : 0;
        const formattedReviews: Review[] = rpcData.map((item: any) => ({
          id: item.id,
          listing_id: item.listing_id,
          reviewer_id: item.reviewer_id,
          booking_id: item.booking_id,
          rating: Number(item.rating),
          comment: item.comment || item.review_text || '',
          created_at: item.created_at,
          reviewer: {
            id: item.reviewer_id,
            full_name: item.reviewer_name || 'Verified Renter',
          },
        }));
        return { reviews: formattedReviews, totalCount };
      }
    } catch {
      // Fallback below
    }

    let query = supabase
      .from('reviews')
      .select(`
        *,
        reviewer:users!reviews_reviewer_id_fkey (
          id,
          full_name
        )
      `, { count: 'exact' })
      .eq('listing_id', listingId)
      .eq('moderation_status', 'APPROVED')
      .order('created_at', { ascending: false });

    if (ratingFilter !== null) {
      if (ratingFilter === 3) {
        query = query.lte('rating', 3);
      } else {
        query = query.eq('rating', ratingFilter);
      }
    }

    const end = start + limit - 1;
    query = query.range(start, end);

    const { data, count, error } = await query;
    if (error) throw error;

    const formattedReviews: Review[] = (data || []).map((item: any) => ({
      id:          item.id,
      listing_id:  item.listing_id,
      reviewer_id: item.reviewer_id,
      booking_id:  item.booking_id,
      rating:      item.rating,
      comment:     item.comment || item.review_text || '',
      created_at:  item.created_at,
      reviewer: item.reviewer ? {
        id:        item.reviewer.id,
        full_name: item.reviewer.full_name || 'Verified Renter',
      } : undefined,
    }));

    return {
      reviews: formattedReviews,
      totalCount: count || 0
    };
  } catch (err) {
    console.error(`[reviews] getListingReviewsPaginated failed for listing ${listingId}:`, err);
    return { reviews: [], totalCount: 0 };
  }
}

export async function getOwnerReviews(ownerId: string): Promise<ReviewResponse[]> {
  try {
    const { data: rpcData, error: rpcErr } = await supabase.rpc('get_public_reviews', {
      p_listing_id: null,
      p_owner_id: ownerId,
      p_rating_filter: null,
      p_min_rating: null,
      p_limit: 50,
      p_offset: 0,
    });

    if (!rpcErr && Array.isArray(rpcData)) {
      return rpcData.map((r: any) => ({
        id: r.id,
        bookingId: r.booking_id,
        reviewerId: r.reviewer_id,
        reviewerName: r.reviewer_name || 'Verified Renter',
        revieweeId: r.reviewee_id,
        revieweeName: r.reviewee_name || 'Verified Owner',
        rating: Number(r.rating),
        reviewText: r.review_text || r.comment || '',
        moderationStatus: r.moderation_status as any,
        createdAt: r.created_at,
      }));
    }
  } catch {
    // Fallback below
  }

  const { data: reviewsData, error } = await supabase
    .from('reviews')
    .select('id, booking_id, reviewer_id, reviewee_id, rating, comment, review_text, moderation_status, created_at')
    .eq('reviewee_id', ownerId)
    .eq('moderation_status', 'APPROVED');

  if (error || !reviewsData) {
    return [];
  }

  const userIds = Array.from(new Set([
    ...reviewsData.map(r => r.reviewer_id),
    ...reviewsData.map(r => r.reviewee_id)
  ]));

  const { data: usersData } = await supabase
    .from('users_public')
    .select('id, full_name')
    .in('id', userIds)
    .then((res) => (res.error ? { data: [] } : res));

  const nameMap = new Map((usersData || []).map((u: any) => [u.id, u.full_name]));

  return reviewsData.map((r: any) => ({
    id: r.id,
    bookingId: r.booking_id,
    reviewerId: r.reviewer_id,
    reviewerName: nameMap.get(r.reviewer_id) || 'Verified Renter',
    revieweeId: r.reviewee_id,
    revieweeName: nameMap.get(r.reviewee_id) || 'Verified Owner',
    rating: r.rating,
    reviewText: r.review_text || r.comment || '',
    moderationStatus: r.moderation_status as any,
    createdAt: r.created_at,
  }));
}

export async function getOwnerTrustScore(ownerId: string): Promise<TrustScoreResponse> {
  const { data, error } = await supabase
    .from('trust_scores')
    .select('*')
    .eq('user_id', ownerId)
    .maybeSingle();

  if (error) {
    console.error('[ReviewService] Error loading trust score:', error);
  }

  if (!data) {
    return {
      userId: ownerId,
      averageRating: null,
      totalReviews: 0,
      completionRate: null,
      cancellationRate: null,
      disputeRate: null,
      reputationScore: null,
      updatedAt: new Date().toISOString(),
      responseRate: null,
      lastBookingDate: null,
      verificationLevel: 'LEVEL_1',
    };
  }

  return {
    userId: data.user_id,
    averageRating: data.average_rating ? Number(data.average_rating) : null,
    totalReviews: data.total_reviews,
    completionRate: data.completion_rate ? Number(data.completion_rate) : null,
    cancellationRate: data.cancellation_rate ? Number(data.cancellation_rate) : null,
    disputeRate: data.dispute_rate ? Number(data.dispute_rate) : null,
    reputationScore: data.reputation_score ? Number(data.reputation_score) : null,
    updatedAt: data.updated_at,
    responseRate: data.response_rate ? Number(data.response_rate) : null,
    lastBookingDate: data.last_booking_date,
    verificationLevel: data.verification_level || 'LEVEL_1',
  };
}

export function getReviewSummary(reviews: ReviewResponse[]): ReviewSummary {
  const approved = reviews.filter(r => r.moderationStatus === 'APPROVED');
  const totalCount = approved.length;
  
  const ratingDistribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  
  approved.forEach(r => {
    ratingDistribution[r.rating] = (ratingDistribution[r.rating] || 0) + 1;
    sum += r.rating;
  });

  const averageRating = totalCount > 0 ? Number((sum / totalCount).toFixed(1)) : 0;

  return {
    averageRating,
    totalCount,
    ratingDistribution,
  };
}

export async function moderateReview(reviewId: string, status: string): Promise<ReviewResponse> {
  const { data: review, error: updateError } = await supabase
    .from('reviews')
    .update({ moderation_status: status.toUpperCase() })
    .eq('id', reviewId)
    .select()
    .single();

  if (updateError || !review) {
    throw new Error(updateError?.message || 'Failed to update moderation status directly on Supabase.');
  }

  const { data: reviewerProfile } = await supabase
    .from('users_public')
    .select('full_name')
    .eq('id', review.reviewer_id)
    .maybeSingle();

  const { data: revieweeProfile } = await supabase
    .from('users_public')
    .select('full_name')
    .eq('id', review.reviewee_id)
    .maybeSingle();

  return {
    id: review.id,
    bookingId: review.booking_id,
    reviewerId: review.reviewer_id,
    reviewerName: (reviewerProfile as any)?.full_name || 'GoRentls Renter',
    revieweeId: review.reviewee_id,
    revieweeName: (revieweeProfile as any)?.full_name || 'GoRentls Owner',
    rating: review.rating,
    reviewText: review.review_text,
    moderationStatus: review.moderation_status,
    createdAt: review.created_at,
  };
}

export async function getAllReviewsAdmin(): Promise<ReviewResponse[]> {
  const { data: reviewsData, error } = await supabase
    .from('reviews')
    .select('id, booking_id, reviewer_id, reviewee_id, rating, review_text, moderation_status, created_at')
    .order('created_at', { ascending: false });

  if (error || !reviewsData) {
    return [];
  }

  const userIds = Array.from(new Set([
    ...reviewsData.map(r => r.reviewer_id),
    ...reviewsData.map(r => r.reviewee_id)
  ]));

  const { data: usersData } = await supabase
    .from('users_public')
    .select('id, full_name')
    .in('id', userIds);

  const nameMap = new Map((usersData || []).map(u => [u.id, u.full_name]));

  return reviewsData.map(r => ({
    id: r.id,
    bookingId: r.booking_id,
    reviewerId: r.reviewer_id,
    reviewerName: nameMap.get(r.reviewer_id) || 'GoRentls User',
    revieweeId: r.reviewee_id,
    revieweeName: nameMap.get(r.reviewee_id) || 'GoRentls User',
    rating: r.rating,
    reviewText: r.review_text,
    moderationStatus: r.moderation_status as any,
    createdAt: r.created_at,
  }));
}

/**
 * Fetch verified high-quality testimonials for the homepage
 * Filters: Rating >= 4, comment text > 50 characters, completed bookings
 */
export async function getHomepageTestimonials(limit = 6): Promise<Review[]> {
  try {
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_public_reviews', {
        p_listing_id: null,
        p_owner_id: null,
        p_rating_filter: null,
        p_min_rating: 4,
        p_limit: Math.max(limit * 4, 24),
        p_offset: 0,
      });

      if (!rpcErr && Array.isArray(rpcData)) {
        return rpcData
          .map((item: any) => ({
            id: item.id,
            listing_id: item.listing_id,
            reviewer_id: item.reviewer_id,
            booking_id: item.booking_id,
            rating: Number(item.rating),
            comment: item.comment || item.review_text || '',
            created_at: item.created_at,
            reviewer: {
              id: item.reviewer_id,
              full_name: item.reviewer_name || 'Verified Renter',
            },
            listing: item.listing_title
              ? { title: item.listing_title }
              : undefined,
          }))
          .filter((r: Review) => r.comment && r.comment.trim().length > 50)
          .slice(0, limit);
      }
    } catch {
      // Fallback below
    }

    const { data, error } = await supabase
      .from('reviews')
      .select(`
        *,
        reviewer:users!reviews_reviewer_id_fkey (
          id,
          full_name
        ),
        booking:bookings!reviews_booking_id_fkey (
          listing:listings (
            title
          )
        )
      `)
      .eq('moderation_status', 'APPROVED')
      .gte('rating', 4)
      .order('created_at', { ascending: false });

    if (error) throw error;

    // Filter reviews locally to find high-quality comments (e.g. length > 50 characters)
    const filtered = (data || [])
      .map((item: any) => {
        const bookingData = Array.isArray(item.booking) ? item.booking[0] : item.booking;
        const listingData = bookingData ? (Array.isArray(bookingData.listing) ? bookingData.listing[0] : bookingData.listing) : null;
        
        return {
          id:          item.id,
          listing_id:  item.listing_id,
          reviewer_id: item.reviewer_id,
          booking_id:  item.booking_id,
          rating:      item.rating,
          comment:     item.comment || item.review_text || '',
          created_at:  item.created_at,
          reviewer: item.reviewer ? {
            id:        item.reviewer.id,
            full_name: item.reviewer.full_name || 'Verified Renter',
          } : undefined,
          listing: listingData ? {
            title: listingData.title
          } : undefined,
        };
      })
      .filter((r: Review) => r.comment && r.comment.trim().length > 50)
      .slice(0, limit);

    return filtered;
  } catch (err) {
    console.error('[reviews] getHomepageTestimonials failed:', err);
    return [];
  }
}
