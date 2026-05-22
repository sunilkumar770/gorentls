// src/app/(dashboard)/owner/page.tsx
import { getCurrentUser } from '@/lib/auth'
import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { Button } from '@/components/ui/Button'
import { Typography } from '@/components/ui/Typography'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui/EmptyState'
import { EarningsChart } from '@/components/analytics/EarningsChart'
import { AlertCircle, TrendingUp, Info, ShieldCheck, CheckCircle2, ChevronRight } from 'lucide-react'
import { BookingRequestCard } from '@/app/(dashboard)/components/BookingRequestCard'
import { AutoApproveToggle } from '@/app/(dashboard)/components/AutoApproveToggle'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'

import { createClient } from '@supabase/supabase-js'

async function getOwnerData(ownerId: string, token: string) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  
  if (!supabaseUrl || !supabaseAnonKey) {
    return { listings: [], drafts: [], pendingBookings: [], earnings: { totalEarned: 0, pendingPayout: 0 }, stats: [] }
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  })

  try {
    // Combined published and draft listings query into 1 request to minimize DB roundtrips.
    // Also simplified select columns for bookings to minimize heavy nested joins.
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
          renter:users!bookings_renter_id_fkey (full_name),
          listings!inner (
            title,
            owner_id
          )
        `)
        .eq('listings.owner_id', ownerId)
        .order('created_at', { ascending: false })
    ])

    const allListings = listingsRes.data || []
    const bookingsData = bookingsRes.data || []

    const listingsData = allListings.filter((item: any) => item.is_published === true)
    const draftsData = allListings.filter((item: any) => item.is_published !== true)

    const listings = listingsData.map((item: any) => ({
      ...item,
      pricePerDay: Number(item.price_per_day) || 0,
      isPublished: item.is_published,
      isAvailable: item.is_available,
    }))

    const drafts = draftsData.map((item: any) => ({
      ...item,
      pricePerDay: Number(item.price_per_day) || 0,
      isPublished: item.is_published,
      isAvailable: item.is_available,
    }))

    // Calculate Earnings dynamically
    let totalEarned = 0
    let pendingPayout = 0
    const now = new Date()
    const currentMonth = now.getMonth()
    const currentYear = now.getFullYear()

    bookingsData.forEach((b: any) => {
      const amt = Number(b.rental_amount) || 0
      const bDate = new Date(b.created_at)
      if (
        ['COMPLETED', 'IN_USE', 'CONFIRMED'].includes(b.status) &&
        bDate.getMonth() === currentMonth &&
        bDate.getFullYear() === currentYear
      ) {
        totalEarned += amt
      }
      if (['CONFIRMED', 'IN_USE'].includes(b.status)) {
        pendingPayout += amt
      }
    })

    const earnings = { totalEarned, pendingPayout }

    // Map pending bookings for UI
    const pendingBookings = bookingsData
      .filter((b: any) => b.status === 'PENDING')
      .map((b: any) => ({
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

    // Map stats for Recharts (8 weeks)
    const stats: any[] = []
    const weekMap: Record<string, { earnings: number; bookings: number }> = {}
    const eightWeeksAgo = new Date()
    eightWeeksAgo.setDate(eightWeeksAgo.getDate() - 56)

    bookingsData
      .filter((b: any) => {
        const date = new Date(b.created_at)
        return date >= eightWeeksAgo && ['COMPLETED', 'IN_USE', 'CONFIRMED'].includes(b.status)
      })
      .forEach((b: any) => {
        const date = new Date(b.created_at)
        const weekStart = new Date(date)
        weekStart.setDate(date.getDate() - date.getDay())
        const key = `Wk ${weekStart.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`
        if (!weekMap[key]) weekMap[key] = { earnings: 0, bookings: 0 }
        weekMap[key].earnings += Number(b.rental_amount) || 0
        weekMap[key].bookings += 1
      })

    Object.entries(weekMap).forEach(([week, values]: any) => {
      stats.push({ week, ...values })
    })

    return { listings, drafts, pendingBookings, earnings, stats }
  } catch (err) {
    console.error('Error fetching owner data:', err)
    return { listings: [], drafts: [], pendingBookings: [], earnings: { totalEarned: 0, pendingPayout: 0 }, stats: [] }
  }
}

export default async function OwnerDashboardPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get('gorentals_token')?.value ?? ''
  const user = await getCurrentUser()

  if (!user) redirect('/login?from=/owner')
  if (user.role !== 'OWNER' && user.role !== 'ADMIN') redirect('/dashboard')

  const { listings, drafts, pendingBookings: allPendingBookings, earnings, stats } = await getOwnerData(user.id, token)

  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const pendingBookings = (allPendingBookings || []).filter((booking: any) => {
    if (!booking.startDate) return false
    const start = new Date(booking.startDate)
    start.setHours(0, 0, 0, 0)
    return start >= today
  })

  return (
    <div className="space-y-8 animate-in fade-in duration-normal max-w-7xl mx-auto px-4 md:px-0">
      
      {/* ✅ FIXED: High-contrast, premium, fully visible KYC Banner */}
      {!user.isVerified && (
        <div className="bg-status-warn-bg dark:bg-status-warning-bg/15 border-2 border-status-warning-border dark:border-status-warning-border/20 rounded-3xl p-6 shadow-[var(--shadow-md)] transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-6 animate-in fade-in duration-normal">
          <div className="flex gap-4 items-start">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center shrink-0">
              <AlertCircle className="w-6 h-6 text-amber-800 dark:text-amber-400" />
            </div>
            <div>
              <Typography variant="h4" className="text-black dark:text-slate-50 font-bold tracking-tight">
                Identity Verification Required
              </Typography>
              <p className="mt-1 text-sm text-black dark:text-slate-300 font-sans leading-relaxed">
                Your listings are currently held in draft mode. Complete your KYC verification to start accepting bookings and earning active payouts.
              </p>
            </div>
          </div>
          {/* High-visibility primary brand action button */}
          <Button asChild variant="primary" size="md" className="rounded-full shadow-md hover:shadow-lg transition-all font-semibold shrink-0 active:scale-95 duration-100">
            <Link href="/dashboard/profile">Complete Verification</Link>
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
            <Typography variant="h2" className="text-black dark:text-white font-manrope font-black tracking-tight leading-tight">
              {user.storeName ?? `${user.fullName.split(' ')[0]}'s Store`}
            </Typography>
            <div className="flex items-center gap-2 mt-1">
              <Typography variant="body-sm" className="font-semibold text-slate-700 dark:text-slate-400">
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

      {/* ✅ REDESIGNED: Premium grid with custom cards that stand out on any background */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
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
            <Typography variant="h4" className="text-black dark:text-white font-bold tracking-tight">
              <TrendingUp className="w-5 h-5 text-brand-primary" />
              Earnings Trend
            </Typography>
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Last 8 Weeks
            </span>
          </div>
          <Card className="p-6 bg-surface-lowest dark:bg-surface-subtle border-border-subtle/50 shadow-[0_4px_20px_rgba(11,28,48,0.03)] rounded-3xl">
            <EarningsChart data={stats} />
          </Card>
        </div>

        <div className="space-y-4">
          <Typography variant="h4" className="text-black dark:text-white font-bold tracking-tight">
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
          <Typography variant="h4" className="flex items-center gap-2 text-black dark:text-white font-bold tracking-tight">
            New Requests
            {pendingBookings.length > 0 && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-brand-primary text-white text-xs font-bold">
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
            <Typography variant="body-md" className="font-bold text-black dark:text-white">All Caught Up</Typography>
            <Typography variant="body-sm" className="text-slate-600 dark:text-slate-400 mt-1">New rental requests from customers will show up here.</Typography>
          </div>
        ) : (
          <div className="space-y-3">
            {pendingBookings.slice(0, 5).map((booking: any) => (
              <BookingRequestCard key={booking.id} booking={booking} />
            ))}
          </div>
        )}
      </div>

      {/* Owner Inventory */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Typography variant="h4" className="text-black dark:text-white font-bold tracking-tight">Your Inventory</Typography>
          <Link href="/owner/listings" className="text-sm text-brand-primary font-bold hover:underline inline-flex items-center gap-0.5">
            Manage items <ChevronRight className="w-4 h-4" />
          </Link>
        </div>

        {listings.length === 0 ? (
          <div className="bg-surface-lowest dark:bg-surface-subtle p-8 rounded-3xl border border-border-subtle/50 dark:border-slate-800 text-center flex flex-col items-center justify-center shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
            <span className="text-4xl mb-3">🏷️</span>
            <Typography variant="body-md" className="font-bold text-black dark:text-white">No active listings</Typography>
            <Typography variant="body-sm" className="text-slate-600 dark:text-slate-400 mt-1 mb-4">Add your first item to start earning today.</Typography>
            <Button asChild variant="secondary" size="sm" className="bg-brand-primary text-white border-none rounded-full px-6">
              <Link href="/create-listing">Add Item</Link>
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {listings.slice(0, 6).map((item: any) => (
              <OwnerListingCard key={item.id} item={item} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function StatItem({ label, value, highlight, variant }: { label: string; value: any; highlight?: boolean; variant?: 'success' | 'brand' }) {
  return (
    <div className={cn(
      "bg-surface-lowest dark:bg-surface-subtle p-5 rounded-2xl border border-border-subtle/40 dark:border-slate-800/80 shadow-[0_4px_20px_rgba(11,28,48,0.03)]",
      "hover:shadow-[0_10px_30px_rgba(11,28,48,0.05)] hover:-translate-y-0.5 transition-all duration-300",
      highlight && "border-brand-300 dark:border-brand-800 bg-brand-50/10 dark:bg-brand-950/10"
    )}>
      <Typography variant="label" className="text-slate-600 dark:text-slate-400 font-bold block mb-1 text-[10px] uppercase tracking-wider">{label}</Typography>
      <Typography variant="h3" className={cn(
        "text-2xl font-black font-display tracking-tight mt-0.5",
        variant === 'success' ? 'text-emerald-600 dark:text-emerald-400' : 
        highlight ? 'text-brand-600 dark:text-brand-400' : 'text-black dark:text-slate-50'
      )}>
        {value}
      </Typography>
    </div>
  )
}

function OwnerListingCard({ item }: { item: any }) {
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
        <Typography variant="body-sm" className="font-bold text-black dark:text-slate-50 truncate leading-snug">{item.title}</Typography>
        <div className="flex items-center justify-between mt-3">
          <Typography variant="body-md" className="font-black text-brand-primary dark:text-brand-400">
            ₹{item.pricePerDay?.toLocaleString('en-IN')}/day
          </Typography>
          <Link
            href={`/owner/listings/${item.id}/edit`}
            className="text-xs font-bold text-slate-600 hover:text-brand-primary dark:text-slate-400 dark:hover:text-brand-400 transition-colors uppercase tracking-wider"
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
        <Typography variant="body-sm" className="font-bold text-black dark:text-slate-50 leading-none">{title}</Typography>
        <Typography variant="body-xs" className="mt-1.5 leading-relaxed text-slate-700 dark:text-slate-400">{desc}</Typography>
      </div>
    </div>
  )
}
