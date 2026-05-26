// src/app/(dashboard)/_data.ts
import { getCurrentUserFull } from '@/lib/auth';
import { cookies } from 'next/headers';
import { createClient } from '@supabase/supabase-js';
import type { Profile } from '@/types';

export interface RenterDashboardLayoutData {
  user: Profile;
  summary: {
    totalBookings: number;
    unreadNotifications: number;
    unreadMessages: number;
  };
}

export interface OwnerDashboardLayoutData {
  user: Profile;
  summary: {
    totalListings: number;
    pendingBookings: number;
    upcomingBookings: number;
    unreadNotifications: number;
    unreadMessages: number;
  };
}

async function getSupabaseServerClient() {
  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value;
  if (!token) return null;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  
  if (!supabaseUrl || !supabaseAnonKey) {
    console.warn('[getSupabaseServerClient] Supabase environment variables are missing');
    return null;
  }

  return createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  });
}

export async function loadRenterDashboardLayoutData(): Promise<RenterDashboardLayoutData | null> {
  try {
    const user = await getCurrentUserFull();
    if (!user) return null;

    const supabase = await getSupabaseServerClient();
    if (!supabase) {
      return {
        user,
        summary: { totalBookings: 0, unreadNotifications: 0, unreadMessages: 0 }
      };
    }

    // Parallel counts fetch
    const [bookingsRes, notificationsRes, renterConvsRes, ownerConvsRes] = await Promise.all([
      supabase
        .from('bookings')
        .select('*', { count: 'exact', head: true })
        .eq('renter_id', user.id),
      supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('is_read', false),
      supabase
        .from('conversations')
        .select('renter_unread')
        .eq('renter_id', user.id),
      supabase
        .from('conversations')
        .select('owner_unread')
        .eq('owner_id', user.id)
    ]);

    const renterUnread = (renterConvsRes.data || []).reduce((sum, c) => sum + (c.renter_unread || 0), 0);
    const ownerUnread = (ownerConvsRes.data || []).reduce((sum, c) => sum + (c.owner_unread || 0), 0);
    const unreadMessages = renterUnread + ownerUnread;

    return {
      user,
      summary: {
        totalBookings: bookingsRes.count || 0,
        unreadNotifications: notificationsRes.count || 0,
        unreadMessages
      }
    };
  } catch (err) {
    console.error('[loadRenterDashboardLayoutData] Error:', err);
    return null;
  }
}

export async function loadOwnerDashboardLayoutData(): Promise<OwnerDashboardLayoutData | null> {
  try {
    const user = await getCurrentUserFull();
    if (!user) return null;

    const supabase = await getSupabaseServerClient();
    if (!supabase) {
      return {
        user,
        summary: { totalListings: 0, pendingBookings: 0, upcomingBookings: 0, unreadNotifications: 0, unreadMessages: 0 }
      };
    }

    // Parallel counts fetch
    const [listingsRes, pendingBookingsRes, upcomingBookingsRes, notificationsRes, renterConvsRes, ownerConvsRes] = await Promise.all([
      supabase
        .from('listings')
        .select('*', { count: 'exact', head: true })
        .eq('owner_id', user.id),
      supabase
        .from('bookings')
        .select('*, listings!inner(owner_id)', { count: 'exact', head: true })
        .eq('listings.owner_id', user.id)
        .eq('status', 'PENDING'),
      supabase
        .from('bookings')
        .select('*, listings!inner(owner_id)', { count: 'exact', head: true })
        .eq('listings.owner_id', user.id)
        .in('status', ['CONFIRMED', 'IN_USE']),
      supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('is_read', false),
      supabase
        .from('conversations')
        .select('renter_unread')
        .eq('renter_id', user.id),
      supabase
        .from('conversations')
        .select('owner_unread')
        .eq('owner_id', user.id)
    ]);

    const renterUnread = (renterConvsRes.data || []).reduce((sum, c) => sum + (c.renter_unread || 0), 0);
    const ownerUnread = (ownerConvsRes.data || []).reduce((sum, c) => sum + (c.owner_unread || 0), 0);
    const unreadMessages = renterUnread + ownerUnread;

    return {
      user,
      summary: {
        totalListings: listingsRes.count || 0,
        pendingBookings: pendingBookingsRes.count || 0,
        upcomingBookings: upcomingBookingsRes.count || 0,
        unreadNotifications: notificationsRes.count || 0,
        unreadMessages
      }
    };
  } catch (err) {
    console.error('[loadOwnerDashboardLayoutData] Error:', err);
    return null;
  }
}
