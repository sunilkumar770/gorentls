import { Suspense } from 'react'
import { Key, Calendar, MessageSquare, Package, Store, ShieldCheck, Loader2 } from 'lucide-react'
import { getCurrentUserFull, resolveServerAuthSession } from '@/lib/auth'
import { OwnerDashboardContent } from '@/app/(dashboard)/owner/components/OwnerDashboardContent'
import { AutoApproveToggle } from '@/app/(dashboard)/components/AutoApproveToggle'
import { getOwnerKycState } from '@/lib/kyc/getOwnerKycState'
import { KycStatusBanner } from '@/components/dashboard/KycStatusBanner'
import { StoreActivationChecklist } from '@/components/dashboard/StoreActivationChecklist'
import { NextBestActionCard } from '@/components/dashboard/NextBestActionCard'
import { DashboardRealtimeRefresher } from '@/components/dashboard/DashboardRealtimeRefresher'

export const preferredRegion = 'bom1'; // Pin serverless execution to Mumbai (Asia-Pacific)
export const maxDuration = 15;        // Prevent long server execution hangs

import { redirect } from 'next/navigation'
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
          empty="No active vehicles"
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
  const [user, resolvedSession] = await Promise.all([
    getCurrentUserFull(),
    resolveServerAuthSession(),
  ]);
  if (!user) {
    redirect('/login?clear=true&from=/dashboard');
  }

  const resolvedParams = await searchParams;
  const accountType = resolveAccountType(user.role, user.userType);
  const shouldPrefetchKyc = ['OWNER', 'ADMIN', 'SUPER_ADMIN'].includes(accountType);
  const prefetchedKycData = shouldPrefetchKyc ? await getOwnerKycState(user.id) : null;
  const isOwner = accountType === 'OWNER' || accountType === 'ADMIN' || accountType === 'SUPER_ADMIN';

  // Option A (Strict Owner Isolation): Owners NEVER view renter mode, regardless of KYC status
  if (isOwner && resolvedParams?.mode === 'renter') {
    redirect('/dashboard');
  }

  // Pure renters without owner accounts are permitted to view renter dashboard
  const isExplicitRenterView = resolvedParams?.mode === 'renter' && !isOwner;
  const workspaceState = getOwnerWorkspaceState(accountType, user.isVerified, user.listingCount);

  // Administrative Control Center: Redirect ADMIN accounts to /admin unless deliberately browsing as customer
  if ((accountType === 'ADMIN' || accountType === 'SUPER_ADMIN') && !isExplicitRenterView) {
    redirect('/admin');
  }

  // Canonical Owner Workspace: Render Owner Command Center directly on /dashboard
  if ((workspaceState === 'OWNER_READY' || workspaceState === 'OWNER_SETUP' || accountType === 'OWNER') && !isExplicitRenterView) {
    const kycData = prefetchedKycData ?? await getOwnerKycState(user.id);
    const isOwnerVerified = user.isVerified || kycData.state === 'approved';
    const listingCount = user.listingCount ?? 0;
    const publishedListingCount = user.publishedListingCount ?? 0;
    const isSetupMode =
      resolvedParams?.state === 'setup' ||
      workspaceState === 'OWNER_SETUP' ||
      publishedListingCount === 0 ||
      kycData.state !== 'approved' ||
      !kycData.hasVerifiedPayout;

    return (
      <div className="space-y-8 animate-in fade-in duration-normal pb-12">
        <DashboardRealtimeRefresher userId={user.id} />

        {/* KYC Status Banner (Top of Overview) */}
        <KycStatusBanner
          state={kycData.state}
          currentStep={kycData.currentStep}
          submittedAt={kycData.submittedAt}
          reviewedAt={kycData.reviewedAt}
          adminNote={kycData.adminNote}
          hasUpi={kycData.hasUpi}
          hasVerifiedPayout={kycData.hasVerifiedPayout}
          videoCallScheduledAt={kycData.videoCallScheduledAt}
          videoCallLink={kycData.videoCallLink}
        />

        {/* Next Best Action Card — shown once verified or when action needed alongside operational overview */}
        {(kycData.state === 'approved' || listingCount > 0) && (
          <NextBestActionCard
            kycState={kycData.state}
            kycStep={kycData.currentStep}
            listingCount={listingCount}
            publishedListingCount={publishedListingCount}
            hasVerifiedPayout={kycData.hasVerifiedPayout}
            adminNote={kycData.adminNote}
          />
        )}

        {/* Store Activation Checklist */}
        {isSetupMode && (
          <StoreActivationChecklist
            kycState={kycData.state}
            kycStep={kycData.currentStep}
            listingCount={listingCount}
            publishedListingCount={publishedListingCount}
            hasUpi={kycData.hasUpi}
            hasVerifiedPayout={kycData.hasVerifiedPayout}
            payoutLabel={kycData.payoutLabel}
            payoutUpiId={kycData.payoutUpiId}
          />
        )}

        {/* Header Banner - Store Overview Command Center */}
        <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50 dark:border-slate-800 p-6 md:p-8 shadow-[0_4px_25px_rgba(11,28,48,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-brand-50 dark:bg-brand-950/20 text-brand-primary dark:text-brand-400 flex items-center justify-center shadow-sm border border-brand-200/20">
              <Store className="w-7 h-7" />
            </div>
            <div>
              <Typography variant="h1" className="text-2xl sm:text-3xl text-text-primary font-display font-black tracking-tight leading-tight">
                {kycData.storeName || `${(user.fullName || 'Owner').split(' ')[0]}'s Store`}
              </Typography>
              <div className="flex items-center gap-2 mt-1">
                <Typography variant="body-sm" className="font-semibold text-text-secondary">
                  Owner Command Center
                </Typography>
                {isOwnerVerified && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 text-xs font-bold uppercase tracking-wider">
                    <ShieldCheck className="w-3.5 h-3.5" /> Verified
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild variant="outline" size="sm" className="rounded-full shrink-0 min-h-[44px] gap-1.5 font-bold">
              <Link href="/dashboard/listings">
                <Package className="w-4 h-4" /> My Inventory
              </Link>
            </Button>
            <Button asChild variant="primary" size="sm" className="bg-brand-primary hover:bg-brand-hover text-white rounded-full shadow-md active:scale-95 duration-100 shrink-0 min-h-[44px]">
              <Link href="/create-listing">+ Create Listing</Link>
            </Button>
          </div>
        </div>

        {(isOwnerVerified || listingCount > 0) && (
          <>
            {/* Auto-Approve Toggle Card */}
            <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50 dark:border-slate-800 p-6 shadow-[0_4px_20px_rgba(11,28,48,0.03)]">
              <AutoApproveToggle 
                initialState={user.autoApproveBookings ?? false} 
                userId={user.id} 
                isVerified={isOwnerVerified} 
                kycState={kycData.state}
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
          </>
        )}
      </div>
    );
  }

  const renterDataPromise = getRenterData(user.id, resolvedSession?.token || '');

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
          <Link href="/search">Explore Vehicles</Link>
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

