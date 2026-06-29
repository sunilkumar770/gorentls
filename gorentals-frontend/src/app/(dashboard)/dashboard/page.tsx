import { Suspense } from 'react'
import { getLightweightUser } from '@/lib/auth'

export const preferredRegion = 'bom1'; // Pin serverless execution to Mumbai (Asia-Pacific)
export const maxDuration = 15;        // Prevent long server execution hangs

import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { BookingCard } from '../components/BookingCard'
import Link from 'next/link'
import { resolveImageUrl } from '@/lib/utils'
import { Button } from '@/components/ui/Button'
import { Typography } from '@/components/ui/Typography'
import { Avatar } from '@/components/ui/Avatar'
import { EmptyState } from '@/components/ui/EmptyState'
import { MessagePreview } from '../components/MessagePreview'
import { Booking, Profile, BookingStatus, PaymentStatus } from '@/types'
import { getSupabaseServerClientCached } from '@/lib/supabase'
import { parseToken, isTokenExpired } from '@/utils/jwt'

interface DbBooking {
  id: number | string;
  start_date: string;
  end_date: string;
  total_days: number;
  rental_amount: number;
  security_deposit: number;
  total_amount: number;
  status: string;
  payment_status: string;
  created_at: string;
  listings: {
    id: number | string;
    title: string;
    city: string | null;
    state: string | null;
    price_per_day: number;
    security_deposit: number;
    images: string[] | null;
    type: string;
  } | null;
}

interface DbConversation {
  id: number | string;
  listing_id: number | string;
  owner_id: number | string;
  renter_id: number | string;
  renter_unread: number;
  owner_unread: number;
  last_message: string | null;
  last_message_at: string | null;
  listings: {
    title: string;
    images: string[] | null;
  } | null;
  renter: {
    id: string;
    full_name: string;
    email: string;
    avatar_url?: string | null;
  } | null;
  owner: {
    id: string;
    full_name: string;
    email: string;
    avatar_url?: string | null;
  } | null;
}

interface DashboardConversation {
  id: string;
  listingId: string;
  listingTitle: string;
  ownerId: string;
  renterId: string;
  unreadCount: number;
  lastMessageAt: string | null;
  lastMessage: {
    content: string | null;
    timestamp: string | null;
  } | null;
  otherUser: {
    fullName: string;
    avatarUrl: string | null;
  } | null;
}

async function getRenterData(userId: string, token: string): Promise<{ bookings: Booking[]; messages: DashboardConversation[] }> {
  const supabase = getSupabaseServerClientCached(token)

  try {
    const [bookingsRes, conversationsRes] = await Promise.all([
      supabase
        .from('bookings')
        .select(`
          id, start_date, end_date, total_days, rental_amount, security_deposit, total_amount, status, payment_status, created_at,
          listings (
            id, title, city, state, price_per_day, security_deposit, images, type
          )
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
        .order('last_message_at', { ascending: false, nullsFirst: false })
    ])

    const bookings: Booking[] = (bookingsRes.data || []).map((data: unknown) => {
      const d = data as DbBooking;
      const listingData = d.listings;
      const rawImages = Array.isArray(listingData?.images) ? listingData.images : [];
      const listingImages = rawImages.map(resolveImageUrl).filter(Boolean) as string[];

      return {
        id: String(d.id),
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
          id: '',
          fullName: 'Customer',
          email: '',
          phone: '',
        },
        owner: {
          id: '',
          fullName: 'Owner',
          email: '',
          phone: '',
        },
        startDate: d.start_date,
        endDate: d.end_date,
        totalDays: Number(d.total_days),
        rentalAmount: Number(d.rental_amount),
        securityDeposit: Number(d.security_deposit),
        totalAmount: Number(d.total_amount),
        status: d.status as BookingStatus,
        paymentStatus: d.payment_status as PaymentStatus,
        createdAt: d.created_at,
        updatedAt: d.created_at,
      }
    })

    const messages: DashboardConversation[] = (conversationsRes.data || [])
      .filter((c: any) => c.owner_id !== c.renter_id)
      .map((data: unknown) => {
      const d = data as DbConversation;
      const listingData = d.listings;
      const ownerData = d.owner;
      const renterData = d.renter;

      const isRenter = String(d.renter_id) === userId;
      const unreadCount = isRenter 
        ? Number(d.renter_unread || 0)
        : Number(d.owner_unread || 0);

      return {
        id: String(d.id),
        listingId: String(d.listing_id),
        listingTitle: listingData?.title || 'Unknown Listing',
        ownerId: String(d.owner_id),
        renterId: String(d.renter_id),
        unreadCount,
        lastMessageAt: d.last_message_at,
        lastMessage: {
          content: d.last_message,
          timestamp: d.last_message_at,
        },
        otherUser: isRenter ? {
          fullName: ownerData?.full_name || 'Owner',
          avatarUrl: ownerData?.avatar_url || '',
        } : {
          fullName: renterData?.full_name || 'Renter',
          avatarUrl: renterData?.avatar_url || '',
        },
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

function RenterDashboardSkeleton() {
  return (
    <div className="space-y-8 animate-pulse">
      {/* Stats Cards Skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="bg-surface-lowest dark:bg-surface-subtle p-6 rounded-3xl border border-border-subtle/50 dark:border-slate-800/80 h-32 flex flex-col justify-between">
            <div className="w-12 h-12 rounded-2xl bg-slate-200 dark:bg-slate-800"></div>
            <div className="h-6 bg-slate-300 dark:bg-slate-700 rounded w-1/3 mt-3"></div>
            <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-1/2"></div>
          </div>
        ))}
      </div>

      {/* Lists Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="space-y-4">
          <div className="h-5 bg-slate-200 dark:bg-slate-800 rounded w-1/4"></div>
          <div className="space-y-3">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="bg-surface-lowest dark:bg-surface-subtle p-5 rounded-2xl border border-border-subtle/50 dark:border-slate-800/80 h-24"></div>
            ))}
          </div>
        </div>
        <div className="space-y-4">
          <div className="h-5 bg-slate-200 dark:bg-slate-800 rounded w-1/4"></div>
          <div className="space-y-3">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="bg-surface-lowest dark:bg-surface-subtle p-5 rounded-2xl border border-border-subtle/50 dark:border-slate-800/80 h-24"></div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

async function RenterDashboardContent({
  renterDataPromise,
  user
}: {
  renterDataPromise: Promise<{ bookings: Booking[]; messages: DashboardConversation[] }>;
  user: Profile;
}) {
  const { bookings, messages } = await renterDataPromise;
  
  // Map backend statuses to dashboard categories
  const activeBookings = (bookings || []).filter((b: Booking) => b.status === 'IN_USE');
  const upcomingBookings = (bookings || []).filter((b: Booking) => ['PENDING', 'CONFIRMED'].includes(b.status));

  return (
    <>
      {/* Stats row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 animate-in fade-in duration-normal">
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
          value={messages.filter((m: DashboardConversation) => m.unreadCount > 0).length}
          icon="💬"
          empty={messages.length > 0 ? "All caught up" : "Inbox empty"}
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
              {bookings.slice(0, 4).map((booking: Booking) => (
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
              {messages.slice(0, 3).map((msg: DashboardConversation) => (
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
    </>
  );
}

export default async function RenterDashboardPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value ?? '';
  
  if (!token) redirect('/login?clear=true&from=/dashboard');
  const payload = parseToken(token);
  if (!payload || isTokenExpired(payload)) redirect('/login?clear=true&from=/dashboard');
  
  const userId = payload.sub;

  const supabase = getSupabaseServerClientCached(token);
  const { data: dbUser } = await supabase
    .from('users')
    .select('full_name')
    .eq('id', userId)
    .single();

  // Pre-fetch auth and renter data in parallel to defeat waterfalls
  const renterDataPromise = getRenterData(userId, token);

  const user = await getLightweightUser();
  if (!user) {
    redirect('/login?clear=true&from=/dashboard');
  }

  if (dbUser?.full_name) {
    user.fullName = dbUser.full_name;
  }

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
              Hey {user?.fullName?.split(' ')[0] ?? user?.email?.split('@')[0] ?? 'there'},
            </Typography>
            <Typography variant="body-sm" className="font-medium text-text-secondary">
              You&apos;re logged in as a <span className="text-brand-primary capitalize">{user.role.toLowerCase()}</span>
            </Typography>
            <Typography variant="body-xs" className="font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mt-1.5 block">
              {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            </Typography>
          </div>
        </div>
        <Button asChild variant="primary" size="lg">
          <Link href="/search">Explore Gear</Link>
        </Button>
      </div>

      <Suspense fallback={<RenterDashboardSkeleton />}>
        <RenterDashboardContent renterDataPromise={renterDataPromise} user={user} />
      </Suspense>
    </div>
  );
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
      <Typography variant="h2" className="text-3xl font-black font-display text-text-primary dark:text-white mb-1 tracking-tight">{value}</Typography>
      <Typography variant="body-sm" className="font-bold text-text-secondary">
        {value === 0 ? empty : label}
      </Typography>
    </div>
  )
}
