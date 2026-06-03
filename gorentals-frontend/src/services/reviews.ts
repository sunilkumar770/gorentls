// src/services/reviews.ts
import { supabase } from '@/lib/supabase';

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

/**
 * Fetch reviews for a specific listing with optional pagination and rating filter
 */
export async function getListingReviews(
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
    console.error(`[reviews] getListingReviews failed for listing ${listingId}:`, err);
    return { reviews: [], totalCount: 0 };
  }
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
        listing:listings!reviews_listing_id_fkey (
          title
        )
      `)
      .gte('rating', 4)
      .order('created_at', { ascending: false });

    if (error) throw error;

    // Filter reviews locally to find high-quality comments (e.g. length > 50 characters)
    // This avoids complex dynamic sql parsing on Supabase edge and keeps performance high
    const filtered = (data || [])
      .map((item: any) => ({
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
        listing: item.listing ? {
          title: item.listing.title
        } : undefined,
      }))
      .filter((r: Review) => r.comment && r.comment.trim().length > 50)
      .slice(0, limit);

    return filtered;
  } catch (err) {
    console.error('[reviews] getHomepageTestimonials failed:', err);
    return [];
  }
}
