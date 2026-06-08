// src/services/reviews.ts
// REST client for reviews and trust scores communicating directly with Spring Boot API

import { getToken } from '@/lib/cookies';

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
  moderationStatus: 'APPROVED' | 'PENDING_REVIEW' | 'HIDDEN' | 'ARCHIVED';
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
  const response = await fetch(`${API_BASE_URL}/reviews`, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify({ bookingId, rating, reviewText }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to submit review');
  }

  return response.json();
}

export async function getListingReviews(listingId: string): Promise<ReviewResponse[]> {
  const response = await fetch(`${API_BASE_URL}/reviews/listing/${listingId}`, {
    method: 'GET',
    headers: getHeaders(),
    next: { revalidate: 0 },
  });

  if (!response.ok) {
    throw new Error('Failed to fetch listing reviews');
  }

  return response.json();
}

export async function getOwnerReviews(ownerId: string): Promise<ReviewResponse[]> {
  const response = await fetch(`${API_BASE_URL}/reviews/user/${ownerId}`, {
    method: 'GET',
    headers: getHeaders(),
    next: { revalidate: 0 },
  });

  if (!response.ok) {
    throw new Error('Failed to fetch owner reviews');
  }

  return response.json();
}

export async function getOwnerTrustScore(ownerId: string): Promise<TrustScoreResponse> {
  const response = await fetch(`${API_BASE_URL}/owner/reputation/${ownerId}`, {
    method: 'GET',
    headers: getHeaders(),
    next: { revalidate: 0 },
  });

  if (!response.ok) {
    throw new Error('Failed to fetch owner trust score');
  }

  return response.json();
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
  const response = await fetch(`${API_BASE_URL}/reviews/${reviewId}/moderate`, {
    method: 'PATCH',
    headers: getHeaders(),
    body: JSON.stringify({ moderationStatus: status.toUpperCase() }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to moderate review');
  }

  return response.json();
}

export async function getAllReviewsAdmin(): Promise<ReviewResponse[]> {
  const response = await fetch(`${API_BASE_URL}/reviews/admin/all`, {
    method: 'GET',
    headers: getHeaders(),
    next: { revalidate: 0 },
  });

  // Fallback to direct query from Supabase in admin dashboard if admin endpoint is not mapped in Spring Boot (safely handle)
  if (!response.ok) {
    throw new Error('Failed to fetch reviews via admin endpoint');
  }

  return response.json();
}
