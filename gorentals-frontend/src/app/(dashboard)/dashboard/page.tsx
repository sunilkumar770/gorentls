import { Suspense } from 'react'
import { Key, Calendar, MessageSquare, Package, Store, ShieldCheck, AlertCircle, CheckCircle2, Circle, ArrowRight, Loader2 } from 'lucide-react'
import { getLightweightUser, getCurrentUserFull } from '@/lib/auth'
import { OwnerDashboardContent } from '@/app/(dashboard)/owner/components/OwnerDashboardContent'
import { AutoApproveToggle } from '@/app/(dashboard)/components/AutoApproveToggle'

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
  searchParams: Promise<{ mode?: string; state?: string; [key: string]: string | string[] | undefined }>;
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
  // Verified KYC-complete owners operate dedicated store operations consoles and never fall back to renter mode
  const isExplicitRenterView = resolvedParams?.mode === 'renter' && !user.isVerified;

  const accountType = resolveAccountType(dbUser?.user_type || user.role, user.userType);
  const workspaceState = getOwnerWorkspaceState(accountType, user.isVerified, user.listingCount);

  // Administrative Control Center: Redirect ADMIN accounts to /admin unless deliberately browsing as customer
  if ((accountType === 'ADMIN' || accountType === 'SUPER_ADMIN') && !isExplicitRenterView) {
    redirect('/admin');
  }

  // Canonical Owner Workspace: Render Owner Command Center directly on /dashboard
  if ((workspaceState === 'OWNER_READY' || workspaceState === 'OWNER_SETUP' || accountType === 'OWNER') && !isExplicitRenterView) {
    const listingCount = user.listingCount ?? 0;
    const isSetupMode = resolvedParams?.state === 'setup' || workspaceState === 'OWNER_SETUP' || listingCount === 0;

    const onboardingSteps = [
      {
        id: 'kyc',
        title: 'Complete KYC Verification',
        description: 'Submit government identification to enable active payout routing and store approval.',
        isComplete: Boolean(user.isVerified),
        href: '/dashboard/kyc',
        actionText: user.isVerified ? 'Verified' : 'Verify KYC',
      },
      {
        id: 'listing',
        title: 'Add First Listing',
        description: 'Upload high-resolution gear pictures, set your daily price, and provide specifications.',
        isComplete: listingCount > 0,
        href: '/create-listing',
        actionText: listingCount > 0 ? 'Listing Added' : '+ Add Listing',
      },
      {
        id: 'publish',
        title: 'Publish Listing',
        description: 'Make your listing discoverable to renters across your local coverage pincodes.',
        isComplete: listingCount > 0,
        href: '/dashboard/listings',
        actionText: listingCount > 0 ? 'Published' : 'Review Drafts',
      },
      {
        id: 'payouts',
        title: 'Configure Payouts',
        description: 'Connect your bank account or UPI VPA to receive automated escrow disbursements.',
        isComplete: false,
        href: '/dashboard/payouts',
        actionText: 'Configure',
      },
    ];

    return (
      <div className="space-y-8 animate-in fade-in duration-normal pb-12">
        {/* Onboarding Checklist Banner when in setup mode */}
        {isSetupMode && (
          <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border-2 border-brand-primary/20 p-6 md:p-8 shadow-[0_4px_25px_rgba(11,28,48,0.04)] space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border-subtle pb-5">
              <div>
                <span className="text-xs font-bold uppercase tracking-widest text-brand-primary">Owner Onboarding</span>
                <Typography variant="h2" className="text-xl sm:text-2xl font-black text-text-primary mt-1">
                  Store Activation Checklist
                </Typography>
                <Typography variant="body-xs" className="text-text-secondary mt-1 max-w-xl">
                  Complete these readiness milestones to launch your store, accept automated bookings, and unlock full real-time analytics.
                </Typography>
              </div>
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-brand-50 dark:bg-brand-950/40 border border-brand-200/50 text-brand-primary text-xs font-bold self-start md:self-auto">
                <span>{onboardingSteps.filter(s => s.isComplete).length} of {onboardingSteps.length} Completed</span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {onboardingSteps.map((step) => (
                <div
                  key={step.id}
                  className={`p-4 rounded-2xl border transition-all flex flex-col justify-between gap-3 ${
                    step.isComplete
                      ? 'bg-emerald-50/50 dark:bg-emerald-950/10 border-emerald-500/20'
                      : 'bg-surface-base dark:bg-slate-900 border-border-subtle/70'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 shrink-0">
                      {step.isComplete ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Circle className="w-5 h-5 text-text-muted" />
                      )}
                    </div>
                    <div>
                      <Typography variant="body-sm" className={`font-bold ${step.isComplete ? 'text-emerald-900 dark:text-emerald-300' : 'text-text-primary'}`}>
                        {step.title}
                      </Typography>
                      <Typography variant="body-xs" className="text-text-secondary mt-0.5 leading-relaxed">
                        {step.description}
                      </Typography>
                    </div>
                  </div>
                  <div className="self-end pt-1">
                    <Button
                      asChild
                      variant={step.isComplete ? 'outline' : 'primary'}
                      size="sm"
                      className="rounded-full text-xs font-bold min-h-[44px]"
                    >
                      <Link href={step.href}>
                        {step.actionText} {!step.isComplete && <ArrowRight className="w-3.5 h-3.5 ml-1 inline" />}
                      </Link>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Identity Verification Warning Banner if unverified and not in setup mode */}
        {!user.isVerified && !isSetupMode && (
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
                  Your listings are held in draft mode until verified. Complete your KYC verification to start accepting bookings and earning active payouts.
                </p>
              </div>
            </div>
            <Button asChild variant="primary" size="md" className="rounded-full shadow-md hover:shadow-lg transition-all font-semibold shrink-0 active:scale-95 duration-100 min-h-[44px]">
              <Link href="/dashboard/kyc">Verify Store (KYC)</Link>
            </Button>
          </div>
        )}

        {/* Header Banner - Store Overview Command Center */}
        <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50 dark:border-slate-800 p-6 md:p-8 shadow-[0_4px_25px_rgba(11,28,48,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-brand-50 dark:bg-brand-950/20 text-brand-primary dark:text-brand-400 flex items-center justify-center shadow-sm border border-brand-200/20">
              <Store className="w-7 h-7" />
            </div>
            <div>
              <Typography variant="h1" className="text-2xl sm:text-3xl text-text-primary font-display font-black tracking-tight leading-tight">
                {(user.fullName || 'Owner').split(' ')[0]}&apos;s Store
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
          <div className="flex items-center gap-3">
            {!user.isVerified && (
              <Button asChild variant="outline" size="sm" className="rounded-full font-bold min-h-[44px]">
                <Link href="/dashboard?mode=renter">Switch to Customer View</Link>
              </Button>
            )}
            <Button asChild variant="primary" size="sm" className="bg-brand-primary hover:bg-brand-hover text-white rounded-full shadow-md active:scale-95 duration-100 shrink-0 min-h-[44px]">
              <Link href="/create-listing">+ Create Listing</Link>
            </Button>
          </div>
        </div>

        {/* Auto-Approve Toggle Card */}
        <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50 dark:border-slate-800 p-6 shadow-[0_4px_20px_rgba(11,28,48,0.03)]">
          <AutoApproveToggle 
            initialState={user.autoApproveBookings ?? false} 
            userId={user.id} 
            isVerified={user.isVerified} 
          />
        </div>

        {/* Store Performance (Action Center + Metrics + Calendar + Fast Inventory) */}
        <div className="space-y-4">
          <Typography variant="h3" className="text-text-primary font-black tracking-tight">Store Performance</Typography>
          <Suspense fallback={
            <div className="h-40 bg-surface-lowest rounded-[2rem] border border-border-subtle/30 flex items-center justify-center text-text-muted text-xs font-bold gap-2 animate-pulse">
              <Loader2 className="w-4 h-4 animate-spin text-brand-primary" />
              <span>Synchronizing real-time analytics stream...</span>
            </div>
          }>
            <OwnerDashboardContent userId={user.id} isVerified={user.isVerified} />
          </Suspense>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-in fade-in duration-normal">
      {/* Customer Preview Banner for Owners */}
      {(workspaceState === 'OWNER_READY' || workspaceState === 'OWNER_SETUP' || accountType === 'OWNER') && (
        <div className="bg-brand-50 dark:bg-brand-950/30 border border-brand-200/60 dark:border-brand-800/30 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-brand-primary">
            <span>You are browsing GoRentls as a customer. Your store and listings remain active.</span>
          </div>
          <Button asChild variant="primary" size="sm" className="rounded-full shrink-0 font-bold min-h-[44px]">
            <Link href="/dashboard">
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

