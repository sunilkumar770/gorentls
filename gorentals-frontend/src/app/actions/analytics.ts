// src/app/actions/analytics.ts
'use server';

import { cookies } from 'next/headers';
import { getCurrentUser } from '@/lib/auth';
import { getSupabaseServerClient } from '@/lib/supabase';
import { AnalyticsDataPoint, OwnerAnalyticsData } from '@/types/analytics';

function getCustomRangeDailyBuckets(start: Date, end: Date) {
  const buckets: Record<string, { label: string; timestamp: string; earnings: number; bookings: number }> = {};
  
  const current = new Date(start);
  current.setHours(0, 0, 0, 0);
  
  const targetEnd = new Date(end);
  targetEnd.setHours(0, 0, 0, 0);
  
  let safetyCounter = 0;
  // Limit to max 366 days range to prevent performance degradation or infinite loops
  while (current <= targetEnd && safetyCounter < 366) {
    const key = current.toDateString();
    const label = current.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    buckets[key] = {
      label,
      timestamp: current.toISOString(),
      earnings: 0,
      bookings: 0
    };
    current.setDate(current.getDate() + 1);
    safetyCounter++;
  }
  return buckets;
}

function getCustomRangeHourlyBuckets(date: Date) {
  const buckets: Record<string, { label: string; timestamp: string; earnings: number; bookings: number }> = {};
  const base = new Date(date);
  base.setHours(0, 0, 0, 0);
  
  for (let i = 0; i < 24; i++) {
    const d = new Date(base);
    d.setHours(i);
    const key = i.toString().padStart(2, '0') + ':00';
    buckets[key] = {
      label: key,
      timestamp: d.toISOString(),
      earnings: 0,
      bookings: 0
    };
  }
  return buckets;
}

export async function getCustomRangeAnalytics(ownerId: string, fromDate: string, toDate: string) {
  // Authentication check
  const user = await getCurrentUser();
  if (!user) {
    throw new Error('Unauthorized: User not logged in');
  }
  const accountType = resolveAccountType(user.userType, user.role);
  if (accountType !== 'OWNER' && accountType !== 'ADMIN' && accountType !== 'SUPER_ADMIN') {
    throw new Error('Unauthorized: Insufficient permissions');
  }
  if (accountType !== 'ADMIN' && accountType !== 'SUPER_ADMIN' && user.id !== ownerId) {
    throw new Error('Unauthorized: Owner mismatch');
  }

  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value || '';
  
  if (!token) {
    return {
      dataPoints: [],
      aggregates: { earnings: 0, bookings: 0, avgValue: 0 }
    };
  }

  const supabase = getSupabaseServerClient(token);

  const start = new Date(`${fromDate}T00:00:00`);
  const end = new Date(`${toDate}T23:59:59.999`);

  const isSingleDay = fromDate === toDate;

  try {
    // Query bookings in custom range
    const { data: bookingsData, error } = await supabase
      .from('bookings')
      .select(`
        id,
        rental_amount,
        total_amount,
        status,
        start_date,
        end_date,
        created_at,
        listing_id,
        listings!inner (
          id,
          title,
          owner_id
        )
      `)
      .eq('listings.owner_id', ownerId)
      .gte('created_at', start.toISOString())
      .lte('created_at', end.toISOString())
      .order('created_at', { ascending: true });

    if (error) {
      console.error('Error fetching custom analytics:', error.message);
      throw new Error(error.message);
    }

    const bookings = bookingsData || [];

    // Initialize buckets
    const buckets = isSingleDay 
      ? getCustomRangeHourlyBuckets(start)
      : getCustomRangeDailyBuckets(start, end);

    let totalEarnings = 0;
    let completedBookingsCount = 0;

    bookings.forEach((b: any) => {
      const bDate = new Date(b.created_at);
      const amt = Number(b.rental_amount) || 0;
      const status = b.status;

      // F-07: Strictly count only confirmed/settled revenue states; exclude unpaid PENDING and PENDING_PAYMENT
      if (['COMPLETED', 'IN_USE', 'CONFIRMED', 'RETURNED'].includes(status)) {
        totalEarnings += amt;
        completedBookingsCount += 1;

        if (isSingleDay) {
          const hrKey = bDate.getHours().toString().padStart(2, '0') + ':00';
          if (buckets[hrKey]) {
            buckets[hrKey].earnings += amt;
            buckets[hrKey].bookings += 1;
          }
        } else {
          const dayKey = new Date(bDate.getFullYear(), bDate.getMonth(), bDate.getDate()).toDateString();
          if (buckets[dayKey]) {
            buckets[dayKey].earnings += amt;
            buckets[dayKey].bookings += 1;
          }
        }
      }
    });

    const dataPoints: AnalyticsDataPoint[] = Object.values(buckets);

    return {
      dataPoints,
      aggregates: {
        earnings: totalEarnings,
        bookings: completedBookingsCount,
        avgValue: completedBookingsCount > 0 ? Math.round(totalEarnings / completedBookingsCount) : 0,
      }
    };
  } catch (err: any) {
    console.error('Server Action getCustomRangeAnalytics failed:', err);
    throw err;
  }
}

import { resolveAccountType } from '@/lib/roleResolver';

export async function getOwnerAnalytics(ownerId: string): Promise<OwnerAnalyticsData> {
  // Authentication check
  const user = await getCurrentUser();
  if (!user) {
    throw new Error('Unauthorized: User not logged in');
  }
  const accountType = resolveAccountType(user.userType, user.role);
  if (accountType !== 'OWNER' && accountType !== 'ADMIN' && accountType !== 'SUPER_ADMIN') {
    throw new Error('Unauthorized: Insufficient permissions');
  }
  if (accountType !== 'ADMIN' && accountType !== 'SUPER_ADMIN' && user.id !== ownerId) {
    throw new Error('Unauthorized: Owner mismatch');
  }

  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value || '';
  
  if (!token) {
    return {
      today: [],
      last7d: [],
      last30d: [],
      allTime: {
        totalRevenue: 0,
        pendingPayout: 0,
        totalBookings: 0,
        completedBookings: 0,
        confirmedBookings: 0,
        pendingBookings: 0,
        cancelledBookings: 0,
        completionRate: 0,
        cancellationRate: 0,
        averageBookingValue: 0
      },
      listingIds: []
    };
  }

  const supabase = getSupabaseServerClient(token);

  // Fetch listings
  const { data: listingsData, error: listingsError } = await supabase
    .from('listings')
    .select('id')
    .eq('owner_id', ownerId);

  if (listingsError) {
    console.warn('[getOwnerAnalytics] Listings query failed or blocked by RLS:', listingsError.message);
    return {
      today: [],
      last7d: [],
      last30d: [],
      allTime: {
        totalRevenue: 0,
        pendingPayout: 0,
        totalBookings: 0,
        completedBookings: 0,
        confirmedBookings: 0,
        pendingBookings: 0,
        cancelledBookings: 0,
        completionRate: 0,
        cancellationRate: 0,
        averageBookingValue: 0
      },
      listingIds: []
    };
  }

  const listingIds = (listingsData || []).map(l => l.id);

  if (listingIds.length === 0) {
    return {
      today: [],
      last7d: [],
      last30d: [],
      allTime: {
        totalRevenue: 0,
        pendingPayout: 0,
        totalBookings: 0,
        completedBookings: 0,
        confirmedBookings: 0,
        pendingBookings: 0,
        cancelledBookings: 0,
        completionRate: 0,
        cancellationRate: 0,
        averageBookingValue: 0
      },
      listingIds: []
    };
  }

  // Optimized: Query bookings directly using list of owner's listingIds.
  // This uses the index on listing_id and avoids a costly table join.
  const { data: bookingsData, error: bookingsError } = await supabase
    .from('bookings')
    .select('id, rental_amount, total_amount, status, escrow_status, created_at, listing_id')
    .in('listing_id', listingIds)
    .order('created_at', { ascending: true });

  if (bookingsError) {
    throw new Error(`Failed to fetch bookings: ${bookingsError.message}`);
  }

  const bookings = bookingsData || [];

  // Compute time buckets
  const now = new Date();
  
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);

  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
  sevenDaysAgo.setHours(0, 0, 0, 0);

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 29);
  thirtyDaysAgo.setHours(0, 0, 0, 0);

  const todayBuckets = getCustomRangeHourlyBuckets(todayStart);
  const last7dBuckets = getCustomRangeDailyBuckets(sevenDaysAgo, now);
  const last30dBuckets = getCustomRangeDailyBuckets(thirtyDaysAgo, now);

  let totalRevenue = 0;
  let pendingPayout = 0;
  let completedBookings = 0;
  let confirmedBookings = 0;
  let pendingBookings = 0;
  let cancelledBookings = 0;

  bookings.forEach((b: any) => {
    const createdAtStr = b.created_at;
    const bDate = new Date(createdAtStr);
    const amt = Number(b.rental_amount) || 0;
    const status = b.status || '';

    // Update all-time aggregates
    if (status === 'COMPLETED') {
      completedBookings++;
      totalRevenue += amt;
    } else if (['CONFIRMED', 'IN_USE', 'RETURNED'].includes(status)) {
      confirmedBookings++;
      totalRevenue += amt;
      if (['CONFIRMED', 'IN_USE'].includes(status)) {
        pendingPayout += amt;
      }
    } else if (['PENDING', 'PENDING_PAYMENT'].includes(status)) {
      pendingBookings++;
    } else if (status === 'CANCELLED') {
      cancelledBookings++;
    }

    const isRevenueState = ['COMPLETED', 'CONFIRMED', 'IN_USE', 'RETURNED', 'PENDING', 'PENDING_PAYMENT'].includes(status);

    if (isRevenueState) {
      // Check if booking belongs to Today
      if (bDate >= todayStart && bDate <= todayEnd) {
        const hrKey = bDate.getHours().toString().padStart(2, '0') + ':00';
        if (todayBuckets[hrKey]) {
          todayBuckets[hrKey].earnings += amt;
          todayBuckets[hrKey].bookings += 1;
        }
      }

      // Check if booking belongs to Last 7 Days
      if (bDate >= sevenDaysAgo && bDate <= now) {
        const dayKey = new Date(bDate.getFullYear(), bDate.getMonth(), bDate.getDate()).toDateString();
        if (last7dBuckets[dayKey]) {
          last7dBuckets[dayKey].earnings += amt;
          last7dBuckets[dayKey].bookings += 1;
        }
      }

      // Check if booking belongs to Last 30 Days
      if (bDate >= thirtyDaysAgo && bDate <= now) {
        const dayKey = new Date(bDate.getFullYear(), bDate.getMonth(), bDate.getDate()).toDateString();
        if (last30dBuckets[dayKey]) {
          last30dBuckets[dayKey].earnings += amt;
          last30dBuckets[dayKey].bookings += 1;
        }
      }
    }
  });

  const totalBookings = bookings.length;
  const completionRate = totalBookings > 0 ? ((completedBookings + confirmedBookings) / totalBookings) * 100 : 0;
  const cancellationRate = totalBookings > 0 ? (cancelledBookings / totalBookings) * 100 : 0;
  const averageBookingValue = (completedBookings + confirmedBookings) > 0 
    ? totalRevenue / (completedBookings + confirmedBookings) 
    : 0;

  return {
    today: Object.values(todayBuckets),
    last7d: Object.values(last7dBuckets),
    last30d: Object.values(last30dBuckets),
    allTime: {
      totalRevenue,
      pendingPayout,
      totalBookings,
      completedBookings,
      confirmedBookings,
      pendingBookings,
      cancelledBookings,
      completionRate,
      cancellationRate,
      averageBookingValue
    },
    listingIds
  };
}
