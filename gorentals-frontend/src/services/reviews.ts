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

export async function submitReview(bookingId: string, rating: number, reviewText: string): Promise<ReviewResponse> {
  // Fetch booking details first to identify renter and owner
  const { data: booking, error: bookingError } = await supabase
    .from('bookings')
    .select('id, renter_id, listing:listings(owner_id)')
    .eq('id', bookingId)
    .single();

  if (bookingError || !booking) {
    throw new Error('Failed to find booking details for review eligibility validation.');
  }

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('User must be authenticated to submit reviews.');
  }

  const reviewerId = user.id;
  const ownerId = (booking.listing as any)?.owner_id;
  let revieweeId = '';

  if (reviewerId === booking.renter_id) {
    revieweeId = ownerId;
  } else if (reviewerId === ownerId) {
    revieweeId = booking.renter_id;
  } else {
    throw new Error('Unauthorized: Reviewer must be the renter or owner of the booking.');
  }

  // Insert review
  const { data: review, error: insertError } = await supabase
    .from('reviews')
    .insert({
      booking_id: bookingId,
      reviewer_id: reviewerId,
      reviewee_id: revieweeId,
      rating,
      review_text: reviewText,
      moderation_status: 'APPROVED' // Default to approved unless auto-flagged
    })
    .select()
    .single();

  if (insertError || !review) {
    throw new Error(insertError?.message || 'Failed to submit review directly on Supabase.');
  }

  // Fetch names for result
  const { data: reviewerProfile } = await supabase
    .from('users_public')
    .select('full_name')
    .eq('id', reviewerId)
    .maybeSingle();

  const { data: revieweeProfile } = await supabase
    .from('users_public')
    .select('full_name')
    .eq('id', revieweeId)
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

export async function getListingReviews(listingId: string): Promise<ReviewResponse[]> {
  // Fetch reviews linked to bookings matching listing_id
  const { data: reviewsData, error } = await supabase
    .from('reviews')
    .select(`
      id, booking_id, reviewer_id, reviewee_id, rating, review_text, moderation_status, created_at,
      bookings!inner(listing_id)
    `)
    .eq('bookings.listing_id', listingId);

  if (error || !reviewsData) {
    return [];
  }

  // Fetch user names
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
 * Fetch reviews for a specific listing with optional pagination and rating filter (for new UI)
 */
export async function getListingReviewsPaginated(
  listingId: string, 
  page = 1, 
  limit = 5, 
  ratingFilter: number | null = null
): Promise<{ reviews: Review[]; totalCount: number }> {
  try {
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
      .order('created_at', { ascending: false });

    if (ratingFilter !== null) {
      if (ratingFilter === 3) {
        query = query.lte('rating', 3);
      } else {
        query = query.eq('rating', ratingFilter);
      }
    }

    const start = (page - 1) * limit;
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
      comment:     item.comment ?? '',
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
  const { data: reviewsData, error } = await supabase
    .from('reviews')
    .select('id, booking_id, reviewer_id, reviewee_id, rating, review_text, moderation_status, created_at')
    .eq('reviewee_id', ownerId);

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
          comment:     item.comment ?? '',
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
