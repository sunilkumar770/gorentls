// src/app/(dashboard)/owner/page.tsx
import { getCurrentUserFull } from '@/lib/auth'
import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { Suspense } from 'react'
import { Button } from '@/components/ui/Button'
import { Typography } from '@/components/ui/Typography'
import { RealtimeAnalytics } from '@/components/analytics/RealtimeAnalytics'
import { AlertCircle, TrendingUp, Info, ShieldCheck, ChevronRight } from 'lucide-react'
import { BookingRequestCard } from '@/app/(dashboard)/components/BookingRequestCard'
import { AutoApproveToggle } from '@/app/(dashboard)/components/AutoApproveToggle'
import { cn } from '@/lib/utils'
import { createClient } from '@supabase/supabase-js'

interface DbListing {
  id: string;
  title: string;
  description: string | null;
  category: string;
  subcategory: string | null;
  price_per_day: number;
  security_deposit: number;
  is_available: boolean;
  is_published: boolean;
  created_at: string;
  owner_id: string;
  city?: string | null;
  state?: string | null;
  images?: string[] | null;
}

interface DbBookingRow {
  id: string | number;
  rental_amount: number;
  total_amount: number;
  status: string;
  start_date: string;
  end_date: string;
  created_at: string;
  listing_id: string | number;
  renter: { full_name: string } | null;
  listings: { id: string | number; title: string; owner_id: string } | null;
}

interface OwnerDashboardListing extends DbListing {
  pricePerDay: number;
  isPublished: boolean;
  isAvailable: boolean;
}

interface PendingBooking {
  id: string;
  startDate: string;
  endDate: string;
  totalAmount: number;
  status: string;
  renter: {
    fullName: string;
  };
  listing: {
    title: string;
  };
}

interface AnalyticsStats {
  today: { label: string; timestamp: string; earnings: number; bookings: number }[];
  last7d: { label: string; timestamp: string; earnings: number; bookings: number }[];
  last30d: { label: string; timestamp: string; earnings: number; bookings: number }[];
  allTime: {
    totalRevenue: number;
    pendingPayout: number;
    totalBookings: number;
    completedBookings: number;
    confirmedBookings: number;
    pendingBookings: number;
    cancelledBookings: number;
    completionRate: number;
    cancellationRate: number;
    averageBookingValue: number;
  };
  listingIds: string[];
}

export const dynamic = 'force-dynamic'

function getDailyBuckets(daysCount: number) {
  const buckets: Record<string, { label: string; timestamp: string; earnings: number; bookings: number }> = {}
  const now = new Date()
  
  for (let i = daysCount - 1; i >= 0; i--) {
    const d = new Date(now)
    d.setDate(now.getDate() - i)
    d.setHours(0, 0, 0, 0)
    const key = d.toDateString()
    const label = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
    buckets[key] = {
      label,
      timestamp: d.toISOString(),
      earnings: 0,
      bookings: 0
    }
  }
  return buckets
}

function getHourlyBuckets() {
  const buckets: Record<string, { label: string; timestamp: string; earnings: number; bookings: number }> = {}
  const now = new Date()
  now.setMinutes(0, 0, 0)
  
  for (let i = 23; i >= 0; i--) {
    const d = new Date(now)
    d.setHours(now.getHours() - i)
    const key = d.getHours().toString().padStart(2, '0') + ':00'
    buckets[key] = {
      label: key,
      timestamp: d.toISOString(),
      earnings: 0,
      bookings: 0
    }
  }
  return buckets
}

async function getOwnerData(ownerId: string, token: string): Promise<{
  listings: OwnerDashboardListing[];
  drafts: OwnerDashboardListing[];
  pendingBookings: PendingBooking[];
  earnings: { totalEarned: number; pendingPayout: number };
  analyticsStats: AnalyticsStats;
}> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  
  if (!supabaseUrl || !supabaseAnonKey) {
    return { 
      listings: [], 
      drafts: [], 
      pendingBookings: [], 
      earnings: { totalEarned: 0, pendingPayout: 0 }, 
      analyticsStats: {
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
          completionRate: 100,
          cancellationRate: 0,
          averageBookingValue: 0
        },
        listingIds: []
      }
    }
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  })

  try {
    const [listingsRes, bookingsRes] = await Promise.all([
      supabase
        .from('listings')
        .select('*')
        .eq('owner_id', ownerId)
        .order('created_at', { ascending: false }),
      supabase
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
          renter:users!bookings_renter_id_fkey (full_name),
          listings!inner (
            id,
            title,
            owner_id
          )
        `)
        .eq('listings.owner_id', ownerId)
        .order('created_at', { ascending: false })
    ])

    const allListings = (listingsRes.data || []) as DbListing[]
    const bookingsData = (bookingsRes.data || []) as unknown as DbBookingRow[]

    const listingsData = allListings.filter((item) => item.is_published === true)
    const draftsData = allListings.filter((item) => item.is_published !== true)

    const listings: OwnerDashboardListing[] = listingsData.map((item) => ({
      ...item,
      pricePerDay: Number(item.price_per_day) || 0,
      isPublished: item.is_published,
      isAvailable: item.is_available,
    }))

    const drafts: OwnerDashboardListing[] = draftsData.map((item) => ({
      ...item,
      pricePerDay: Number(item.price_per_day) || 0,
      isPublished: item.is_published,
      isAvailable: item.is_available,
    }))

    // Calculate Earnings dynamically (current month)
    let totalEarned = 0
    let pendingPayout = 0
    const now = new Date()
    const currentMonth = now.getMonth()
    const currentYear = now.getFullYear()

    bookingsData.forEach((b: DbBookingRow) => {
      const amt = Number(b.rental_amount) || 0
      const bDate = new Date(b.created_at)
      if (
        ['COMPLETED', 'IN_USE', 'CONFIRMED', 'PENDING_PAYMENT', 'PENDING'].includes(b.status) &&
        bDate.getMonth() === currentMonth &&
        bDate.getFullYear() === currentYear
      ) {
        totalEarned += amt
      }
      if (['CONFIRMED', 'IN_USE', 'PENDING_PAYMENT', 'PENDING'].includes(b.status)) {
        pendingPayout += amt
      }
    })

    const earnings = { totalEarned, pendingPayout }

    // Map pending bookings for UI
    const pendingBookings: PendingBooking[] = bookingsData
      .filter((b: DbBookingRow) => b.status === 'PENDING')
      .map((b: DbBookingRow) => ({
        id: String(b.id),
        startDate: b.start_date,
        endDate: b.end_date,
        totalAmount: Number(b.total_amount) || 0,
        status: b.status,
        renter: {
          fullName: b.renter?.full_name || 'Customer',
        },
        listing: {
          title: b.listings?.title || 'Unknown Item',
        }
      }))

    // Get owner's listing IDs for realtime filtering
    const listingIds = allListings.map((l) => String(l.id))

    // Helper functions for time buckets
    const hourlyBuckets = getHourlyBuckets()
    const sevenDayBuckets = getDailyBuckets(7)
    const thirtyDayBuckets = getDailyBuckets(30)

    // Summary counters
    let allTimeRevenue = 0
    let allTimePendingPayout = 0
    const totalBookingsCount = bookingsData.length
    let completedBookingsCount = 0
    let confirmedBookingsCount = 0
    let pendingBookingsCount = 0
    let cancelledBookingsCount = 0

    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)

    const sevenDaysAgo = new Date()
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7)
    sevenDaysAgo.setHours(0, 0, 0, 0)

    const thirtyDaysAgo = new Date()
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)
    thirtyDaysAgo.setHours(0, 0, 0, 0)

    bookingsData.forEach((b: DbBookingRow) => {
      const bDate = new Date(b.created_at)
      const amt = Number(b.rental_amount) || 0
      const status = b.status

      // Increment status counters
      if (status === 'COMPLETED') completedBookingsCount++
      else if (status === 'CONFIRMED' || status === 'IN_USE') confirmedBookingsCount++
      else if (status === 'PENDING' || status === 'PENDING_PAYMENT') pendingBookingsCount++
      else if (['CANCELLED', 'REJECTED'].includes(status)) cancelledBookingsCount++

      if (['COMPLETED', 'IN_USE', 'CONFIRMED', 'PENDING_PAYMENT', 'PENDING'].includes(status)) {
        allTimeRevenue += amt
        if (['CONFIRMED', 'IN_USE', 'PENDING_PAYMENT', 'PENDING'].includes(status)) {
          allTimePendingPayout += amt
        }

        // Today bucket
        if (bDate >= todayStart) {
          const hrKey = bDate.getHours().toString().padStart(2, '0') + ':00'
          if (hourlyBuckets[hrKey]) {
            hourlyBuckets[hrKey].earnings += amt
            hourlyBuckets[hrKey].bookings += 1
          }
        }

        // 7 days bucket
        if (bDate >= sevenDaysAgo) {
          const dayKey = new Date(bDate.getFullYear(), bDate.getMonth(), bDate.getDate()).toDateString()
          if (sevenDayBuckets[dayKey]) {
            sevenDayBuckets[dayKey].earnings += amt
            sevenDayBuckets[dayKey].bookings += 1
          }
        }

        // 30 days bucket
        if (bDate >= thirtyDaysAgo) {
          const dayKey = new Date(bDate.getFullYear(), bDate.getMonth(), bDate.getDate()).toDateString()
          if (thirtyDayBuckets[dayKey]) {
            thirtyDayBuckets[dayKey].earnings += amt
            thirtyDayBuckets[dayKey].bookings += 1
          }
        }
      }
    })

    const nonPending = totalBookingsCount - pendingBookingsCount
    const completionRate = nonPending > 0 ? ((completedBookingsCount + confirmedBookingsCount) / nonPending) * 100 : 100
    const cancellationRate = nonPending > 0 ? (cancelledBookingsCount / nonPending) * 100 : 0
    const activeBookingsCount = completedBookingsCount + confirmedBookingsCount + pendingBookingsCount
    const averageBookingValue = activeBookingsCount > 0 ? allTimeRevenue / activeBookingsCount : 0

    const allTime = {
      totalRevenue: allTimeRevenue,
      pendingPayout: allTimePendingPayout,
      totalBookings: totalBookingsCount,
      completedBookings: completedBookingsCount,
      confirmedBookings: confirmedBookingsCount,
      pendingBookings: pendingBookingsCount,
      cancelledBookings: cancelledBookingsCount,
      completionRate,
      cancellationRate,
      averageBookingValue
    }

    const analyticsStats = {
      today: Object.values(hourlyBuckets),
      last7d: Object.values(sevenDayBuckets),
      last30d: Object.values(thirtyDayBuckets),
      allTime,
      listingIds
    }

    return { listings, drafts, pendingBookings, earnings, analyticsStats }
  } catch (err) {
    console.error('Error fetching owner data:', err)
    return { 
      listings: [], 
      drafts: [], 
      pendingBookings: [], 
      earnings: { totalEarned: 0, pendingPayout: 0 }, 
      analyticsStats: {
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
          completionRate: 100,
          cancellationRate: 0,
          averageBookingValue: 0
        },
        listingIds: []
      }
    }
  }
}

function OwnerDashboardSkeleton() {
  return (
    <div className="space-y-8 animate-pulse">
      {/* Basic stats skeleton */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        {[...Array(5)].map((_, i) => (
          <div key={i} className="bg-surface-lowest dark:bg-surface-subtle p-5 rounded-2xl border border-border-subtle/40 dark:border-slate-800/80 h-[100px] flex flex-col justify-between">
            <div className="h-2.5 bg-slate-200 dark:bg-slate-800 rounded w-2/3"></div>
            <div className="h-6 bg-slate-300 dark:bg-slate-700 rounded w-1/2"></div>
          </div>
        ))}
      </div>

      {/* Analytics & Performance skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-4">
          <div className="h-5 bg-slate-200 dark:bg-slate-800 rounded w-1/4"></div>
          <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50 dark:border-slate-800 h-96"></div>
        </div>
        <div className="space-y-4">
          <div className="h-5 bg-slate-200 dark:bg-slate-800 rounded w-1/3"></div>
          <div className="space-y-3">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="bg-surface-lowest dark:bg-surface-subtle p-5 rounded-2xl border border-border-subtle/50 dark:border-slate-800/80 h-24"></div>
            ))}
          </div>
        </div>
      </div>

      {/* Requests skeleton */}
      <div className="space-y-4">
        <div className="h-5 bg-slate-200 dark:bg-slate-800 rounded w-1/5"></div>
        <div className="space-y-3">
          {[...Array(2)].map((_, i) => (
            <div key={i} className="bg-surface-lowest dark:bg-surface-subtle p-6 rounded-3xl border border-border-subtle/50 dark:border-slate-800 h-20"></div>
          ))}
        </div>
      </div>

      {/* Inventory skeleton */}
      <div className="space-y-4">
        <div className="h-5 bg-slate-200 dark:bg-slate-800 rounded w-1/5"></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 overflow-hidden h-80">
              <div className="aspect-[4/3] bg-slate-200 dark:bg-slate-800"></div>
              <div className="p-5 space-y-3">
                <div className="h-4 bg-slate-300 dark:bg-slate-700 rounded w-3/4"></div>
                <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-1/2"></div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

async function OwnerDashboardContent({ ownerId, token }: { ownerId: string; token: string }) {
  const { listings, drafts, pendingBookings: allPendingBookings, earnings, analyticsStats } = await getOwnerData(ownerId, token)

  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const pendingBookings = (allPendingBookings || []).filter((booking: PendingBooking) => {
    if (!booking.startDate) return false
    const start = new Date(booking.startDate)
    start.setHours(0, 0, 0, 0)
    return start >= today
  })

  return (
    <>
      {/* Grid of basic stats */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 animate-in fade-in duration-normal">
        <StatItem label="Active Listings" value={listings.length} />
        <StatItem label="New Requests" value={pendingBookings.length} highlight={pendingBookings.length > 0} />
        <Link href="/owner/drafts" className="block focus:outline-none">
          <StatItem label="Draft Items" value={drafts.length} highlight={drafts.length > 0} />
        </Link>
        <StatItem 
          label="This Month" 
          value={earnings?.totalEarned != null ? `₹${earnings.totalEarned.toLocaleString('en-IN')}` : '₹0'} 
          variant="success"
        />
        <StatItem 
          label="Payout Balance" 
          value={earnings?.pendingPayout != null ? `₹${earnings.pendingPayout.toLocaleString('en-IN')}` : '₹0'} 
        />
      </div>

      {/* Analytics & Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <Typography variant="h4" className="text-text-primary font-bold tracking-tight flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-brand-primary" />
              Store Analytics
            </Typography>
          </div>
          <RealtimeAnalytics ownerId={ownerId} initialStats={analyticsStats} />
        </div>

        <div className="space-y-4">
          <Typography variant="h4" className="text-text-primary font-bold tracking-tight flex items-center gap-2">
            <Info className="w-5 h-5 text-brand-primary" />
            Performance Tips
          </Typography>
          <div className="space-y-3">
            <TipCard 
              icon="📸" 
              title="Add 5 High-Quality Photos" 
              desc="Listings with more photos get 2.4x more inquiries." 
            />
            <TipCard 
              icon="⚡" 
              title="Faster Response Time" 
              desc="Replying within 1 hour boosts search visibility." 
            />
            <TipCard 
              icon="🛡️" 
              title="Review Descriptions" 
              desc="Mention included accessories clearly to avoid customer disputes." 
            />
          </div>
        </div>
      </div>

      {/* Pending Booking Requests */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Typography variant="h4" className="flex items-center gap-2 text-text-primary font-bold tracking-tight">
            New Requests
            {pendingBookings.length > 0 && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-brand-primary text-white text-xs font-bold">
                {pendingBookings.length}
              </span>
            )}
          </Typography>
          <Link href="/owner/bookings" className="text-sm text-brand-primary font-bold hover:underline inline-flex items-center gap-0.5">
            Manage all <ChevronRight className="w-4 h-4" />
          </Link>
        </div>
        
        {pendingBookings.length === 0 ? (
          <div className="bg-surface-lowest dark:bg-surface-subtle p-8 rounded-3xl border border-border-subtle/50 dark:border-slate-800 text-center flex flex-col items-center justify-center shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
            <span className="text-4xl mb-3">📋</span>
            <Typography variant="body-md" className="font-bold text-text-primary">All Caught Up</Typography>
            <Typography variant="body-sm" className="text-text-secondary mt-1">New rental requests from customers will show up here.</Typography>
          </div>
        ) : (
          <div className="space-y-3">
            {pendingBookings.slice(0, 5).map((booking: PendingBooking) => (
              <BookingRequestCard key={booking.id} booking={booking} />
            ))}
          </div>
        )}
      </div>

      {/* Owner Inventory */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Typography variant="h4" className="text-text-primary font-bold tracking-tight">Your Inventory</Typography>
          <Link href="/owner/listings" className="text-sm text-brand-primary font-bold hover:underline inline-flex items-center gap-0.5">
            Manage items <ChevronRight className="w-4 h-4" />
          </Link>
        </div>

        {listings.length === 0 ? (
          <div className="bg-surface-lowest dark:bg-surface-subtle p-8 rounded-3xl border border-border-subtle/50 dark:border-slate-800 text-center flex flex-col items-center justify-center shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
            <span className="text-4xl mb-3">🏷️</span>
            <Typography variant="body-md" className="font-bold text-text-primary">No active listings</Typography>
            <Typography variant="body-sm" className="text-text-secondary mt-1 mb-4">Add your first item to start earning today.</Typography>
            <Button asChild variant="secondary" size="sm" className="bg-brand-primary text-white border-none rounded-full px-6">
              <Link href="/create-listing">Add Item</Link>
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {listings.slice(0, 6).map((item: OwnerDashboardListing) => (
              <OwnerListingCard key={item.id} item={item} />
            ))}
          </div>
        )}
      </div>
    </>
  )
}

export default async function OwnerDashboardPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get('gorentals_token')?.value ?? ''
  const user = await getCurrentUserFull()

  if (!user) redirect('/login?from=/owner')
  if (user.role !== 'OWNER' && user.role !== 'ADMIN') redirect('/dashboard')

  return (
    <div className="space-y-8 animate-in fade-in duration-normal max-w-7xl mx-auto px-4 md:px-0">
      
      {/* identity verification banner */}
      {!user.isVerified && (
        <div className="bg-status-warn-bg dark:bg-status-warning-bg/15 border-2 border-status-warning-border dark:border-status-warning-border/20 rounded-3xl p-6 shadow-[var(--shadow-md)] transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-6 animate-in fade-in duration-normal">
          <div className="flex gap-4 items-start">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center shrink-0">
              <AlertCircle className="w-6 h-6 text-amber-800 dark:text-amber-400" />
            </div>
            <div>
              <Typography variant="h4" className="text-text-primary font-bold tracking-tight">
                Identity Verification Required
              </Typography>
              <p className="mt-1 text-sm text-text-secondary font-sans leading-relaxed">
                Your listings are currently held in draft mode. Complete your KYC verification to start accepting bookings and earning active payouts.
              </p>
            </div>
          </div>
          <Button asChild variant="primary" size="md" className="rounded-full shadow-md hover:shadow-lg transition-all font-semibold shrink-0 active:scale-95 duration-100">
            <Link href="/owner/kyc">Verify Store (KYC)</Link>
          </Button>
        </div>
      )}

      {/* Header Banner - Store Overview */}
      <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50 dark:border-slate-800 p-6 md:p-8 shadow-[0_4px_25px_rgba(11,28,48,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-brand-50 dark:bg-brand-950/20 text-brand-primary dark:text-brand-400 flex items-center justify-center text-3xl shadow-sm border border-brand-200/20">
            🏬
          </div>
          <div>
            <Typography variant="h2" className="text-text-primary font-manrope font-black tracking-tight leading-tight">
              {user.storeName ?? `${user.fullName.split(' ')[0]}'s Store`}
            </Typography>
            <div className="flex items-center gap-2 mt-1">
              <Typography variant="body-sm" className="font-semibold text-text-secondary">
                Owner Command Center
              </Typography>
              {user.isVerified && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 text-xs font-bold uppercase tracking-wider">
                  <ShieldCheck className="w-3.5 h-3.5" /> Verified
                </span>
              )}
            </div>
          </div>
        </div>
        <Button asChild variant="primary" size="lg" className="bg-brand-primary hover:bg-brand-hover text-white rounded-full shadow-md active:scale-95 duration-100 shrink-0">
          <Link href="/create-listing">+ Create Listing</Link>
        </Button>
      </div>

      {/* Auto-Approve Toggle Card */}
      <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50 dark:border-slate-800 p-6 shadow-[0_4px_20px_rgba(11,28,48,0.03)]">
        <AutoApproveToggle initialEnabled={user.autoApproveBookings ?? false} />
      </div>

      <Suspense fallback={<OwnerDashboardSkeleton />}>
        <OwnerDashboardContent ownerId={user.id} token={token} />
      </Suspense>
    </div>
  )
}


function StatItem({ label, value, highlight, variant }: { label: string; value: string | number; highlight?: boolean; variant?: 'success' | 'brand' }) {
  return (
    <div className={cn(
      "bg-surface-lowest dark:bg-surface-subtle p-5 rounded-2xl border border-border-subtle/40 dark:border-slate-800/80 shadow-[0_4px_20px_rgba(11,28,48,0.03)]",
      "hover:shadow-[0_10px_30px_rgba(11,28,48,0.05)] hover:-translate-y-0.5 transition-all duration-300",
      highlight && "border-brand-300 dark:border-brand-800 bg-brand-50/10 dark:bg-brand-950/10"
    )}>
      <Typography variant="label" className="text-text-tertiary font-bold block mb-1 text-[10px] uppercase tracking-wider">{label}</Typography>
      <Typography variant="h3" className={cn(
        "text-2xl font-black font-display tracking-tight mt-0.5",
        variant === 'success' ? 'text-status-success-text' : 
        highlight ? 'text-brand-primary' : 'text-text-primary'
      )}>
        {value}
      </Typography>
    </div>
  )
}

function OwnerListingCard({ item }: { item: OwnerDashboardListing }) {
  return (
    <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 overflow-hidden shadow-[0_4px_20px_rgba(11,28,48,0.02)] hover:shadow-[0_12px_32px_rgba(11,28,48,0.06)] hover:-translate-y-0.5 transition-all duration-300 group">
      <div className="aspect-[4/3] bg-surface-base dark:bg-slate-900 relative overflow-hidden">
        {item.images?.[0] ? (
          <img src={item.images[0]} alt={item.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
        ) : (
          <div className="flex items-center justify-center h-full text-slate-300 dark:text-slate-700 text-4xl">📷</div>
        )}
        <div className="absolute top-3 right-3">
          {item.isPublished ? (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 text-[10px] font-bold uppercase tracking-wider shadow-sm">
              Active
            </span>
          ) : (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 text-[10px] font-bold uppercase tracking-wider shadow-sm">
              Draft
            </span>
          )}
        </div>
      </div>
      <div className="p-5">
        <Typography variant="body-sm" className="font-bold text-text-primary truncate leading-snug">{item.title}</Typography>
        <div className="flex items-center justify-between mt-3">
          <Typography variant="body-md" className="font-black text-brand-primary dark:text-brand-400">
            ₹{item.pricePerDay?.toLocaleString('en-IN')}/day
          </Typography>
          <Link
            href={`/owner/listings/${item.id}/edit`}
            className="text-xs font-bold text-text-secondary hover:text-brand-primary transition-colors uppercase tracking-wider"
          >
            EDIT
          </Link>
        </div>
      </div>
    </div>
  )
}

function TipCard({ icon, title, desc }: { icon: string; title: string; desc: string }) {
  return (
    <div className="bg-surface-lowest dark:bg-surface-subtle p-5 rounded-2xl border border-border-subtle/50 dark:border-slate-800/80 shadow-[0_4px_20px_rgba(11,28,48,0.02)] hover:border-brand-300 dark:hover:border-brand-800 transition-all duration-300 flex gap-4">
      <span className="text-2xl shrink-0 leading-none">{icon}</span>
      <div>
        <Typography variant="body-sm" className="font-bold text-text-primary leading-none">{title}</Typography>
        <Typography variant="body-xs" className="mt-1.5 leading-relaxed text-text-secondary">{desc}</Typography>
      </div>
    </div>
  )
}
