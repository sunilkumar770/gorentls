// src/services/reviews.ts
// REST client for reviews and trust scores with Supabase direct fallback

import { getToken } from '@/lib/cookies';
import { supabase } from '@/lib/supabase';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8080/api';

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

function getHeaders(token?: string) {
  const activeToken = token || getToken();
  return {
    'Content-Type': 'application/json',
    ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
  };
}

export async function submitReview(bookingId: string, rating: number, reviewText: string): Promise<ReviewResponse> {
  try {
    const response = await fetch(`${API_BASE_URL}/reviews`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ bookingId, rating, reviewText }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.message || 'Failed to submit review via REST');
    }

    return await response.json();
  } catch (networkError) {
    console.warn('[ReviewService] Spring Boot API failed, falling back to direct Supabase mutation:', networkError);
    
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
        moderation_status: 'PENDING_REVIEW' // Default states
      })
      .select()
      .single();

    if (insertError || !review) {
      throw new Error(insertError?.message || 'Failed to insert review directly into Supabase.');
    }

    // Fetch names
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
}

export async function getListingReviews(listingId: string): Promise<ReviewResponse[]> {
  try {
    const response = await fetch(`${API_BASE_URL}/reviews/listing/${listingId}`, {
      method: 'GET',
      headers: getHeaders(),
      next: { revalidate: 0 },
    });

    if (!response.ok) {
      throw new Error('Failed to fetch listing reviews via REST');
    }

    return await response.json();
  } catch (networkError) {
    console.warn('[ReviewService] Spring Boot API failed, falling back to direct Supabase query (Listing Reviews):', networkError);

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
}

export async function getOwnerReviews(ownerId: string): Promise<ReviewResponse[]> {
  try {
    const response = await fetch(`${API_BASE_URL}/reviews/user/${ownerId}`, {
      method: 'GET',
      headers: getHeaders(),
      next: { revalidate: 0 },
    });

    if (!response.ok) {
      throw new Error('Failed to fetch owner reviews via REST');
    }

    return await response.json();
  } catch (networkError) {
    console.warn('[ReviewService] Spring Boot API failed, falling back to direct Supabase query (Owner Reviews):', networkError);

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
}

export async function getOwnerTrustScore(ownerId: string): Promise<TrustScoreResponse> {
  try {
    const response = await fetch(`${API_BASE_URL}/owner/reputation/${ownerId}`, {
      method: 'GET',
      headers: getHeaders(),
      next: { revalidate: 0 },
    });

    if (!response.ok) {
      throw new Error('Failed to fetch owner trust score via REST');
    }

    return await response.json();
  } catch (networkError) {
    console.warn('[ReviewService] Spring Boot API failed, falling back to direct Supabase query (Trust Score):', networkError);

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
  try {
    const response = await fetch(`${API_BASE_URL}/reviews/${reviewId}/moderate`, {
      method: 'PATCH',
      headers: getHeaders(),
      body: JSON.stringify({ moderationStatus: status.toUpperCase() }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.message || 'Failed to moderate review via REST');
    }

    return await response.json();
  } catch (networkError) {
    console.warn('[ReviewService] Spring Boot API failed, falling back to direct Supabase update (Moderate Review):', networkError);

    const { data: review, error: updateError } = await supabase
      .from('reviews')
      .update({ moderation_status: status.toUpperCase() })
      .eq('id', reviewId)
      .select()
      .single();

    if (updateError || !review) {
      throw new Error(updateError?.message || 'Failed to update moderation status directly on Supabase.');
    }

    // Fetch names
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
}

export async function getAllReviewsAdmin(): Promise<ReviewResponse[]> {
  try {
    const response = await fetch(`${API_BASE_URL}/reviews/admin/all`, {
      method: 'GET',
      headers: getHeaders(),
      next: { revalidate: 0 },
    });

    if (!response.ok) {
      throw new Error('Failed to fetch reviews via admin endpoint');
    }

    return await response.json();
  } catch (networkError) {
    console.warn('[ReviewService] Spring Boot API failed, falling back to direct Supabase query (Admin List):', networkError);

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
}

