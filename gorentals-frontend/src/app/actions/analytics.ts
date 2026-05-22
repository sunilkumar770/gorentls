// src/app/actions/analytics.ts
'use server';

import { cookies } from 'next/headers';
import { getCurrentUser } from '@/lib/auth';
import { createClient } from '@supabase/supabase-js';
import { AnalyticsDataPoint } from '@/types/analytics';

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
  if (user.role !== 'OWNER' && user.role !== 'ADMIN') {
    throw new Error('Unauthorized: Insufficient permissions');
  }
  if (user.role !== 'ADMIN' && user.id !== ownerId) {
    throw new Error('Unauthorized: Owner mismatch');
  }

  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value ?? '';
  
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  
  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      dataPoints: [],
      aggregates: { earnings: 0, bookings: 0, avgValue: 0 }
    };
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  });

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

      if (['COMPLETED', 'IN_USE', 'CONFIRMED', 'PENDING_PAYMENT', 'PENDING'].includes(status)) {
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
