import { Suspense } from 'react'
import { Key, Calendar, MessageSquare, Package } from 'lucide-react'
import { getLightweightUser, getCurrentUserFull } from '@/lib/auth'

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
import { parseToken, isTokenExpired, verifyAndParseToken } from '@/utils/jwt'
import { resolveAccountType, getOwnerWorkspaceState } from '@/lib/roleResolver'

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
  const visibleBookings = (bookings || []).filter((b: Booking) => b.status !== 'EXPIRED');

  return (
    <>
      {/* Stats row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 animate-in fade-in duration-normal">
        <StatCard
          label="Active Rentals"
          value={activeBookings.length}
          icon={<Key className="w-6 h-6" aria-hidden="true" />}
          empty="No active gear"
          variant="success"
        />
        <StatCard
          label="Upcoming"
          value={upcomingBookings.length}
          icon={<Calendar className="w-6 h-6" aria-hidden="true" />}
          empty="Nothing planned"
          variant="info"
        />
        <StatCard
          label="Unread Messages"
          value={messages.filter((m: DashboardConversation) => m.unreadCount > 0).length}
          icon={<MessageSquare className="w-6 h-6" aria-hidden="true" />}
          empty={messages.length > 0 ? "All caught up" : "Inbox empty"}
          variant="brand"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Active bookings */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <Typography variant="h2">Rentals</Typography>
            <Link
              href="/dashboard/bookings"
              className="text-sm text-brand-primary hover:underline font-semibold"
            >
              See all
            </Link>
          </div>
          {visibleBookings.length === 0 ? (
            <EmptyState
              icon={<Package className="w-8 h-8 text-text-muted" aria-hidden="true" />}
              title="No bookings found"
              description="Your active and upcoming rentals will appear here."
              action={<Button asChild variant="secondary" size="sm"><Link href="/search">Start Browsing</Link></Button>}
            />
          ) : (
            <div className="space-y-3">
              {visibleBookings.slice(0, 4).map((booking: Booking) => (
                <BookingCard key={booking.id} booking={booking} />
              ))}
            </div>
          )}
        </section>

        {/* Recent messages */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <Typography variant="h2">Messages</Typography>
            <Link
              href="/dashboard/messages"
              className="text-sm text-brand-primary hover:underline font-semibold"
            >
              Inbox
            </Link>
          </div>
          {messages.length === 0 ? (
            <EmptyState
              icon={<MessageSquare className="w-8 h-8 text-text-muted" aria-hidden="true" />}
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
    </>
  );
}

interface PageProps {
  searchParams: Promise<{ mode?: string }>;
}

export default async function RenterDashboardPage({ searchParams }: PageProps) {
  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value || '';
  
  if (!token) redirect('/login?clear=true&from=/dashboard');
  let payload = parseToken(token);
  if (!payload || isTokenExpired(payload)) {
    payload = await verifyAndParseToken(token);
  }
  if (!payload || isTokenExpired(payload)) redirect('/login?clear=true&from=/dashboard');
  
  const userId = payload.sub;

  const supabase = getSupabaseServerClientCached(token);
  const { data: dbUser } = await supabase
    .from('users')
    .select('full_name, user_type')
    .eq('id', userId)
    .maybeSingle();

  // Pre-fetch auth and renter data in parallel to defeat waterfalls
  const renterDataPromise = getRenterData(userId, token);

  const user = await getCurrentUserFull();
  if (!user) {
    redirect('/login?clear=true&from=/dashboard');
  }

  if (dbUser?.user_type) {
    user.role = dbUser.user_type;
  }

  if (dbUser?.full_name) {
    user.fullName = dbUser.full_name;
  }

  const resolvedParams = await searchParams;
  const isExplicitRenterView = resolvedParams?.mode === 'renter';

  const accountType = resolveAccountType(dbUser?.user_type || user.role, user.userType);
  const workspaceState = getOwnerWorkspaceState(accountType, user.isVerified, user.listingCount);

  // Administrative Control Center: Redirect ADMIN accounts to /admin unless deliberately browsing as customer
  if ((accountType === 'ADMIN' || accountType === 'SUPER_ADMIN') && !isExplicitRenterView) {
    redirect('/admin');
  }

  // Canonical Owner Workspace: If in OWNER_SETUP and not deliberately previewing as customer, redirect to /owner?state=setup
  if (workspaceState === 'OWNER_SETUP' && !isExplicitRenterView) {
    redirect('/owner?state=setup');
  }

  // Canonical Owner Workspace: If in OWNER_READY and not deliberately previewing as customer, redirect to /owner
  if (workspaceState === 'OWNER_READY' && !isExplicitRenterView) {
    redirect('/owner');
  }

  return (
    <div className="space-y-8 animate-in fade-in duration-normal">
      {/* Customer Preview Banner for Owners */}
      {(workspaceState === 'OWNER_READY' || workspaceState === 'OWNER_SETUP') && (
        <div className="bg-brand-50 dark:bg-brand-950/30 border border-brand-200/60 dark:border-brand-800/30 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-brand-primary">
            <span>You are browsing GoRentls as a customer. Your store and listings remain active.</span>
          </div>
          <Button asChild variant="primary" size="sm" className="rounded-full shrink-0 font-bold min-h-[44px]">
            <Link href={workspaceState === 'OWNER_SETUP' ? '/owner?state=setup' : '/owner'}>
              Return to Owner Command Center &rarr;
            </Link>
          </Button>
        </div>
      )}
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
            <Typography variant="h1" className="text-2xl sm:text-3xl font-black font-display text-text-primary dark:text-white">
              Hey {user?.fullName?.split(' ')[0] ?? user?.email?.split('@')[0] ?? 'there'},
            </Typography>
            <Typography variant="body-sm" className="font-medium text-text-secondary">
              You&apos;re logged in as {user.role === 'OWNER' ? 'an' : 'a'} <span className="text-brand-primary font-bold">{user.role === 'OWNER' ? 'Owner' : 'Renter'}</span>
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
  label: string; value: number; icon: React.ReactNode; empty: string; variant: 'success' | 'info' | 'brand'
}) {
  const styles = {
    success: 'bg-status-success-bg text-status-success-text border border-status-success-border/30',
    info:    'bg-status-info-bg text-status-info-text border border-status-info-border/30',
    brand:   'bg-surface-subtle text-brand-primary border border-brand-selected-border/30',
  }

  return (
    <div className="bg-surface-lowest p-6 rounded-3xl border border-border-subtle/50 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all duration-300 flex flex-col group cursor-pointer">
      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-4 shrink-0 transition-transform group-hover:scale-105 duration-300 ${styles[variant]}`}>
        {icon}
      </div>
      <Typography variant="h2" className="text-3xl font-black font-display text-text-primary mb-1 tracking-tight">{value}</Typography>
      <Typography variant="body-sm" className="font-bold text-text-secondary">
        {value === 0 ? empty : label}
      </Typography>
    </div>
  )
}

