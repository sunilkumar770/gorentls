// src/app/(dashboard)/dashboard/page.tsx
import { getCurrentUser } from '@/lib/auth'
import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { BookingCard } from '../components/BookingCard'
import Link from 'next/link'
import { Button } from '@/components/ui/Button'
import { Typography } from '@/components/ui/Typography'
import { Card } from '@/components/ui/Card'
import { Avatar } from '@/components/ui/Avatar'
import { EmptyState } from '@/components/ui/EmptyState'
import { MessagePreview } from '../components/MessagePreview'

import { createClient } from '@supabase/supabase-js'

async function getRenterData(userId: string, token: string) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  
  if (!supabaseUrl || !supabaseAnonKey) {
    return { bookings: [], messages: [] }
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  })

  try {
    const [bookingsRes, conversationsRes] = await Promise.all([
      supabase
        .from('bookings')
        .select(`
          *,
          listings (
            id, title, city, state, price_per_day, security_deposit, images, type,
            users (id, full_name, email, phone)
          ),
          renter:users!bookings_renter_id_fkey (id, full_name, email, phone)
        `)
        .eq('renter_id', userId)
        .order('created_at', { ascending: false }),
      supabase
        .from('conversations')
        .select(`
          *,
          listings (title, images),
          renter:users!conversations_renter_id_fkey (id, full_name, email),
          owner:users!conversations_owner_id_fkey (id, full_name, email)
        `)
        .or(`renter_id.eq.${userId},owner_id.eq.${userId}`)
    ])

    const bookings = (bookingsRes.data || []).map((data: any) => {
      const listingData = data.listings;
      const renterData = data.renter;
      const ownerData = listingData?.users;
      const listingImages = Array.isArray(listingData?.images) ? listingData.images : [];

      return {
        id: String(data.id),
        listing: {
          id: String(listingData?.id || ''),
          title: listingData?.title || '',
          city: listingData?.city || '',
          state: listingData?.state || '',
          pricePerDay: Number(listingData?.price_per_day) || 0,
          securityDeposit: Number(listingData?.security_deposit) || 0,
          images: listingImages,
        },
        renter: {
          id: String(renterData?.id || ''),
          fullName: renterData?.full_name || '',
          email: renterData?.email || '',
          phone: renterData?.phone || '',
        },
        owner: {
          id: String(ownerData?.id || ''),
          fullName: ownerData?.full_name || '',
          email: ownerData?.email || '',
          phone: ownerData?.phone || '',
        },
        startDate: data.start_date,
        endDate: data.end_date,
        totalDays: Number(data.total_days),
        rentalAmount: Number(data.rental_amount),
        securityDeposit: Number(data.security_deposit),
        totalAmount: Number(data.total_amount),
        status: data.status,
        paymentStatus: data.payment_status,
      }
    })

    const messages = (conversationsRes.data || []).map((data: any) => {
      const listingData = data.listings;
      const ownerData = data.owner;
      const renterData = data.renter;

      const isRenter = String(data.renter_id) === userId;
      const unreadCount = isRenter 
        ? Number(data.renter_unread || 0)
        : Number(data.owner_unread || 0);

      return {
        id: String(data.id),
        listingId: String(data.listing_id),
        listingTitle: listingData?.title || 'Unknown Listing',
        ownerId: String(data.owner_id),
        ownerName: ownerData?.full_name || 'Owner',
        renterId: String(data.renter_id),
        renterName: renterData?.full_name || 'Renter',
        lastMessage: data.last_message,
        lastMessageAt: data.last_message_at,
        unreadCount,
      }
    }).sort((a, b) =>
      new Date(b.lastMessageAt ?? 0).getTime() - new Date(a.lastMessageAt ?? 0).getTime()
    )

    return {
      bookings,
      messages: messages.slice(0, 3),
    }
  } catch (err) {
    console.error('[getRenterData] Error:', err)
    return { bookings: [], messages: [] }
  }
}

export default async function RenterDashboardPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get('gorentals_token')?.value ?? ''
  const user = await getCurrentUser()
  if (!user) redirect('/login?from=/dashboard')

  const { bookings, messages } = await getRenterData(user.id, token)
  
  // Map backend statuses to dashboard categories
  const activeBookings = (bookings || []).filter((b: any) => b.status === 'IN_USE')
  const upcomingBookings = (bookings || []).filter((b: any) => ['PENDING', 'CONFIRMED'].includes(b.status))

  return (
    <div className="space-y-8 animate-in fade-in duration-normal">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Avatar 
            src={user.avatarUrl} 
            name={user.fullName} 
            size="xl" 
            className="rounded-2xl" 
          />
          <div>
            <Typography variant="h2">
              Hey {user.fullName.split(' ')[0]},
            </Typography>
            <Typography variant="body-sm" className="font-medium text-black dark:text-text-secondary">
              You're logged in as a <span className="text-brand-primary capitalize">{user.role.toLowerCase()}</span>
            </Typography>
          </div>
        </div>
        <Button asChild variant="primary" size="lg">
          <Link href="/search">Explore Gear</Link>
        </Button>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="Active Rentals"
          value={activeBookings.length}
          icon="🔑"
          empty="No active gear"
          variant="success"
        />
        <StatCard
          label="Upcoming"
          value={upcomingBookings.length}
          icon="📅"
          empty="Nothing planned"
          variant="info"
        />
        <StatCard
          label="Unread Messages"
          value={messages.filter((m: any) => m.unreadCount > 0).length}
          icon="💬"
          empty="Inbox empty"
          variant="brand"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Active bookings */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <Typography variant="h4">Rentals</Typography>
            <Link
              href="/dashboard/bookings"
              className="text-sm text-brand-primary hover:underline font-semibold"
            >
              See all
            </Link>
          </div>
          {bookings.length === 0 ? (
            <EmptyState
              icon="📦"
              title="No bookings found"
              description="Your active and upcoming rentals will appear here."
              action={<Button asChild variant="secondary" size="sm"><Link href="/search">Start Browsing</Link></Button>}
            />
          ) : (
            <div className="space-y-3">
              {bookings.slice(0, 4).map((booking: any) => (
                <BookingCard key={booking.id} booking={booking} />
              ))}
            </div>
          )}
        </section>

        {/* Recent messages */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <Typography variant="h4">Messages</Typography>
            <Link
              href="/dashboard/messages"
              className="text-sm text-brand-primary hover:underline font-semibold"
            >
              Inbox
            </Link>
          </div>
          {messages.length === 0 ? (
            <EmptyState
              icon="💬"
              title="No chats yet"
              description="Conversations with owners will show up here."
            />
          ) : (
            <div className="space-y-3">
              {messages.map((msg: any) => (
                <MessagePreview key={msg.id} conversation={msg} />
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Premium Upgrade CTA */}
      {user.subscriptionStatus !== 'ACTIVE' && (
        <div className="bg-gradient-to-r from-orange-600 via-amber-600 to-amber-700 p-8 text-white flex flex-col md:flex-row items-center justify-between gap-6 overflow-hidden relative rounded-3xl shadow-[0px_12px_32px_rgba(217,119,6,0.18)] border border-amber-500/10">
          <div className="relative z-10 text-center md:text-left">
            <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-white/20 text-white text-[10px] font-extrabold uppercase tracking-wider mb-2">
              👑 Upgrade Available
            </div>
            <Typography variant="h3" className="text-white font-manrope font-black tracking-tight">Upgrade to Premium</Typography>
            <p className="text-white/90 mt-1 max-w-sm font-sans text-sm leading-relaxed">
              Unlock Zero Security Deposits, 2x Trust Score multiplier, and reduced platform commission rates.
            </p>
          </div>
          <Button asChild variant="secondary" size="lg" className="relative z-10 bg-white text-amber-900 hover:bg-white/90 border-none rounded-full font-bold px-8 shadow-md hover:shadow-lg transition-all duration-200">
            <Link href="/subscribe">View Plans</Link>
          </Button>
          {/* Abstract decoration */}
          <div className="absolute top-0 right-0 w-64 h-64 bg-white/15 rounded-full -mr-20 -mt-20 blur-3xl" />
          <div className="absolute bottom-0 left-0 w-32 h-32 bg-orange-400/25 rounded-full -ml-10 -mb-10 blur-2xl" />
        </div>
      )}

      {/* Owner CTA */}
      {user.role === 'RENTER' && (
        <div className="bg-gradient-to-r from-brand-600 via-indigo-600 to-violet-700 p-8 text-white flex flex-col md:flex-row items-center justify-between gap-6 overflow-hidden relative rounded-3xl shadow-[0px_12px_32px_rgba(79,70,229,0.15)] border border-brand-500/10">
          <div className="relative z-10 text-center md:text-left">
            <Typography variant="h3" className="text-white font-manrope font-black tracking-tight">List your own gear</Typography>
            <p className="text-indigo-100/90 mt-2 max-w-sm font-sans text-sm leading-relaxed">
              Join thousands of owners earning passive income from their cameras, tools, and equipment.
            </p>
          </div>
          <Button asChild variant="secondary" size="lg" className="relative z-10 bg-white text-brand-primary hover:bg-brand-50 border-none rounded-full font-bold px-8 shadow-md hover:shadow-lg transition-all duration-200">
            <Link href="/create-listing">Become an Owner</Link>
          </Button>
          {/* Abstract decoration */}
          <div className="absolute top-0 right-0 w-64 h-64 bg-white/15 rounded-full -mr-20 -mt-20 blur-3xl" />
          <div className="absolute bottom-0 left-0 w-32 h-32 bg-brand-400/25 rounded-full -ml-10 -mb-10 blur-2xl" />
        </div>
      )}
    </div>
  )
}

function StatCard({
  label, value, icon, empty, variant
}: {
  label: string; value: number; icon: string; empty: string; variant: 'success' | 'info' | 'brand'
}) {
  const styles = {
    success: 'bg-status-success-bg text-status-success-text border border-status-success-border/30 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-800/30',
    info:    'bg-status-info-bg text-status-info-text border border-status-info-border/30 dark:bg-blue-950/30 dark:text-blue-400 dark:border-blue-800/30',
    brand:   'bg-surface-subtle text-brand-primary border border-brand-selected-border/30 dark:bg-brand-950/20 dark:text-brand-400 dark:border-brand-800/30',
  }

  return (
    <div className="bg-surface-lowest dark:bg-surface-subtle p-6 rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 shadow-[0_4px_20px_rgba(11,28,48,0.02)] hover:shadow-[0_12px_32px_rgba(11,28,48,0.06)] hover:-translate-y-0.5 transition-all duration-300 flex flex-col group cursor-pointer">
      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center text-2xl mb-4 shrink-0 transition-transform group-hover:scale-105 duration-300 ${styles[variant]}`}>
        {icon}
      </div>
      <Typography variant="h2" className="text-3xl font-black font-display text-black dark:text-white mb-1 tracking-tight">{value}</Typography>
      <Typography variant="body-sm" className="font-bold text-black dark:text-slate-400">
        {value === 0 ? empty : label}
      </Typography>
    </div>
  )
}
