'use client'

import { useEffect, useState, useMemo } from 'react'
import Image from 'next/image'
import { useAuth } from '@/hooks/useAuth'
import { getOwnerListings, archiveListing, restoreListing, deleteListing, publishListing } from '@/services/listings'
import type { Listing } from '@/types'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Typography } from '@/components/ui/Typography'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui/EmptyState'
import { toast } from 'react-hot-toast'
import { supabase } from '@/lib/supabase'
import { getSwrCache, setSwrCache, invalidateSwrCache } from '@/lib/swrCache'
import { 
  CheckCircle2, 
  Circle, 
  Car, 
  Package, 
  RefreshCw, 
  AlertCircle,
  MoreVertical,
  Calendar,
  EyeOff,
  RotateCcw,
  Trash2,
  AlertTriangle,
  X,
  Loader2,
  Edit3,
  Rocket,
  ShieldCheck,
  Clock
} from 'lucide-react'

type InventoryFilterTab = 'all' | 'live' | 'offline' | 'draft';

export default function OwnerListingsPage() {
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const [listings, setListings] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isBankLinked, setIsBankLinked] = useState(false)
  const [activeTab, setActiveTab] = useState<InventoryFilterTab>('all')

  // Menu popover state
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)

  // Modal states
  const [archiveModalItem, setArchiveModalItem] = useState<Listing | null>(null)
  const [deleteModalItem, setDeleteModalItem] = useState<Listing | null>(null)
  const [blockedDeleteModalItem, setBlockedDeleteModalItem] = useState<Listing | null>(null)
  const [actionLoading, setActionLoading] = useState(false)

  const fetchListings = (isSilent = false) => {
    if (!user) return
    if (!isSilent) setLoading(true)
    setError(null)

    const bankPromise = Promise.resolve(
      supabase
        .from('owner_payout_accounts')
        .select('status')
        .eq('owner_id', user.id)
        .maybeSingle()
    )
      .then((res: any) => res?.data?.status === 'VERIFIED')
      .catch((err: any) => {
        console.warn('Bank link check skipped:', err)
        return isBankLinked
      })

    Promise.all([getOwnerListings(), bankPromise])
      .then(([data, bankLinked]) => {
        const normalizedListings = data || []
        setListings(normalizedListings)
        setIsBankLinked(bankLinked)
        setSwrCache(`owner-listings:${user.id}`, {
          listings: normalizedListings,
          isBankLinked: bankLinked,
        })
        if (!isSilent) setLoading(false)
      })
      .catch(err => {
        console.error('Failed to load listings:', err)
        setError(err?.message || 'Failed to load inventory listings')
        if (!isSilent) setLoading(false)
      })
  }

  useEffect(() => {
    if (!authLoading && user) {
      const cached = getSwrCache<{ listings: Listing[]; isBankLinked: boolean }>(`owner-listings:${user.id}`)
      if (cached) {
        setListings(cached.data.listings)
        setIsBankLinked(cached.data.isBankLinked)
        setLoading(false)
        fetchListings(true)
      } else {
        fetchListings(false)
      }
    }
  }, [user, authLoading])

  // Close open kebab menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('[data-kebab-menu]')) {
        setOpenMenuId(null)
      }
    }
    document.addEventListener('click', handleClickOutside)
    return () => document.removeEventListener('click', handleClickOutside)
  }, [])

  const isKycApproved = user?.kycStatus === 'APPROVED'
  const actionPath = '/create-listing'
  const actionLabel = 'Create Listing'
  const headerLabel = '+ Add Item'

  // Onboarding steps check
  const kycStatus = user?.kycStatus || 'PENDING'
  const isKycSubmitted = ['PENDING_REVIEW', 'SUBMITTED', 'APPROVED'].includes(kycStatus)

  const steps = useMemo(() => [
    { id: 1, label: 'Email Verified', isComplete: !!user?.email, description: 'Confirm your registered email address.' },
    { id: 2, label: 'KYC Submitted', isComplete: isKycSubmitted, description: 'Provide identity details (PAN/Aadhaar).' },
    { id: 3, label: 'KYC Approved', isComplete: isKycApproved, description: 'Administrative verification of submitted documents.' },
    { id: 4, label: 'Bank Account Linked', isComplete: isBankLinked, description: 'Secure RazorpayX payout details verified.' },
    { id: 5, label: 'First Listing Published', isComplete: listings.length > 0, description: 'Publish at least one listing to start earning.' }
  ], [user?.email, isKycSubmitted, isKycApproved, isBankLinked, listings.length])

  const completedCount = steps.filter(s => s.isComplete).length

  // Categorized counts for tabs & summary
  const counts = useMemo(() => {
    let live = 0
    let offline = 0
    let draft = 0

    for (const item of listings) {
      const rawStatus = (item.status || '').toLowerCase()
      const isArchived = rawStatus === 'archived'
      const isDraft = rawStatus === 'draft' || (!item.is_published && !isArchived)
      const isLive = !isArchived && !isDraft && item.is_published

      if (isArchived) {
        offline += 1
      } else if (isLive) {
        live += 1
      } else {
        draft += 1
      }
    }

    return {
      total: listings.length,
      live,
      offline,
      draft,
    }
  }, [listings])

  // Filtered listings based on active tab
  const filteredListings = useMemo(() => {
    return listings.filter(item => {
      const rawStatus = (item.status || '').toLowerCase()
      const isArchived = rawStatus === 'archived'
      const isDraft = rawStatus === 'draft' || (!item.is_published && !isArchived)
      const isLive = !isArchived && !isDraft && item.is_published

      if (activeTab === 'live') return isLive
      if (activeTab === 'offline') return isArchived
      if (activeTab === 'draft') return isDraft
      return true
    })
  }, [listings, activeTab])

  // Actions
  const handleArchiveConfirm = async () => {
    if (!archiveModalItem) return
    setActionLoading(true)
    try {
      await archiveListing(archiveModalItem.id)
      toast.success(`"${archiveModalItem.title}" has been taken offline.`)
      setArchiveModalItem(null)
      if (user?.id) invalidateSwrCache(`owner-listings:${user.id}`)
      fetchListings(true)
    } catch (err: any) {
      console.error('Archive failed:', err)
      toast.error(err?.message || 'Failed to turn off bookings')
    } finally {
      setActionLoading(false)
    }
  }

  const handleRestore = async (item: Listing) => {
    setActionLoading(true)
    try {
      await restoreListing(item.id)
      toast.success(`"${item.title}" is now active and bookable.`)
      if (user?.id) invalidateSwrCache(`owner-listings:${user.id}`)
      fetchListings(true)
    } catch (err: any) {
      console.error('Restore failed:', err)
      toast.error(err?.message || 'Failed to restore listing')
    } finally {
      setActionLoading(false)
    }
  }

  const handleDeleteClick = (item: Listing) => {
    setOpenMenuId(null)
    if (item.has_future_bookings) {
      setBlockedDeleteModalItem(item)
    } else {
      setDeleteModalItem(item)
    }
  }

  const handleDeleteConfirm = async () => {
    if (!deleteModalItem) return
    setActionLoading(true)
    try {
      await deleteListing(deleteModalItem.id)
      toast.success(`"${deleteModalItem.title}" has been deleted.`)
      setDeleteModalItem(null)
      if (user?.id) invalidateSwrCache(`owner-listings:${user.id}`)
      fetchListings(true)
    } catch (err: any) {
      console.error('Delete failed:', err)
      if (err?.code === 'LISTING_HAS_FUTURE_BOOKINGS') {
        const itemToBlock = deleteModalItem
        setDeleteModalItem(null)
        setBlockedDeleteModalItem(itemToBlock)
      } else {
        toast.error(err?.message || 'Failed to delete listing')
      }
    } finally {
      setActionLoading(false)
    }
  }

  const handlePublishDraft = async (listingId: string) => {
    if (user?.kycStatus !== 'APPROVED') {
      toast.error('Complete KYC to publish listings')
      return
    }
    setActionLoading(true)
    try {
      await publishListing(listingId)
      toast.success('Listing published successfully!')
      if (user?.id) invalidateSwrCache(`owner-listings:${user.id}`)
      fetchListings(true)
    } catch (err: any) {
      console.error('Publish failed:', err)
      toast.error(err?.message || 'Failed to publish listing')
    } finally {
      setActionLoading(false)
    }
  }

  const handleSubmitForVerification = async (listingId: string) => {
    setActionLoading(true)
    try {
      const res = await fetch(`/api/owner/listings/${listingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ submitForVerification: true }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) {
        toast.error(data.message || 'Please complete vehicle details before submitting for verification.')
        router.push(`/owner/listings/${listingId}/edit`)
        return
      }
      toast.success(data.message || 'Submitted for verification!')
      if (user?.id) invalidateSwrCache(`owner-listings:${user.id}`)
      fetchListings(true)
    } catch (err: any) {
      toast.error(err?.message || 'Failed to submit for verification')
    } finally {
      setActionLoading(false)
    }
  }

  if (loading || authLoading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-10 w-48 bg-surface-lowest dark:bg-surface-subtle rounded-xl" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 h-24 bg-surface-lowest dark:bg-surface-subtle rounded-3xl" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-64 bg-surface-lowest dark:bg-surface-subtle rounded-2xl" />
          ))}
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-8 bg-status-danger-bg rounded-3xl border border-status-error-border/20 text-center space-y-4 max-w-md mx-auto my-12">
        <AlertCircle className="w-10 h-10 text-status-danger-text mx-auto" />
        <div className="space-y-1">
          <h3 className="font-bold text-text-primary text-base">Unable to Load Inventory</h3>
          <p className="text-xs text-text-secondary">{error}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => fetchListings(false)} className="gap-1.5 min-h-[44px]">
          <RefreshCw className="w-4 h-4" /> Retry
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Typography variant="h1" className="text-2xl sm:text-3xl font-black text-text-primary">My Inventory</Typography>
        <Button asChild variant="primary" className="min-h-[44px]">
          <Link href={actionPath}>{headerLabel}</Link>
        </Button>
      </div>

      {/* Top Summary Cards - Always Visible */}
      <div className="grid grid-cols-2 sm:grid-cols-4 border border-border-subtle bg-surface-lowest dark:bg-surface-subtle rounded-3xl p-5 gap-y-4 sm:gap-y-0 sm:divide-x divide-border-subtle text-text-primary shadow-sm">
        <div className="space-y-1 pr-2">
          <p className="text-xs font-bold uppercase tracking-wider text-text-muted whitespace-nowrap">Total Listings</p>
          <p className="text-2xl font-black">{counts.total}</p>
        </div>
        <div className="space-y-1 pl-3 sm:pl-4 pr-2">
          <p className="text-xs font-bold uppercase tracking-wider text-text-muted whitespace-nowrap">Live Listings</p>
          <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{counts.live}</p>
        </div>
        <div className="space-y-1 pl-0 sm:pl-4 pr-2 pt-3 sm:pt-0 border-t sm:border-t-0 border-border-subtle">
          <p className="text-xs font-bold uppercase tracking-wider text-text-muted whitespace-nowrap">Offline Listings</p>
          <p className="text-2xl font-black text-slate-600 dark:text-slate-300">{counts.offline}</p>
        </div>
        <div className="space-y-1 pl-3 sm:pl-4 pt-3 sm:pt-0 border-t sm:border-t-0 border-border-subtle">
          <p className="text-xs font-bold uppercase tracking-wider text-text-muted whitespace-nowrap">Draft Listings</p>
          <p className="text-2xl font-black text-amber-600 dark:text-amber-400">{counts.draft}</p>
        </div>
      </div>

      {/* Filter Tabs - Always Visible */}
      <div className="flex items-center gap-2 border-b border-border-subtle pb-3 overflow-x-auto no-scrollbar">
        <button
          onClick={() => setActiveTab('all')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all shrink-0 ${
            activeTab === 'all'
              ? 'bg-brand-primary text-white shadow-sm'
              : 'bg-surface-base dark:bg-surface-subtle text-text-secondary hover:text-text-primary border border-border-subtle'
          }`}
        >
          All ({counts.total})
        </button>
        <button
          onClick={() => setActiveTab('live')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all shrink-0 ${
            activeTab === 'live'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'bg-surface-base dark:bg-surface-subtle text-text-secondary hover:text-text-primary border border-border-subtle'
          }`}
        >
          Live ({counts.live})
        </button>
        <button
          onClick={() => setActiveTab('offline')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all shrink-0 ${
            activeTab === 'offline'
              ? 'bg-slate-700 text-white shadow-sm'
              : 'bg-surface-base dark:bg-surface-subtle text-text-secondary hover:text-text-primary border border-border-subtle'
          }`}
        >
          Offline ({counts.offline})
        </button>
        <button
          onClick={() => setActiveTab('draft')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all shrink-0 ${
            activeTab === 'draft'
              ? 'bg-amber-600 text-white shadow-sm'
              : 'bg-surface-base dark:bg-surface-subtle text-text-secondary hover:text-text-primary border border-border-subtle'
          }`}
        >
          Draft ({counts.draft})
        </button>
      </div>

      {listings.length === 0 ? (
        <div className="space-y-6">
          <EmptyState
            icon={<Package className="w-12 h-12 text-text-muted opacity-40 mx-auto" />}
            title="No active listings"
            description="You haven't listed any items yet."
            action={<Button asChild variant="secondary" className="min-h-[44px]"><Link href={actionPath}>{actionLabel}</Link></Button>}
          />

          <div className="bg-surface-lowest dark:bg-surface-subtle border border-border-subtle rounded-3xl p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-border-subtle/50 pb-3">
              <div>
                <Typography variant="h4" className="text-text-primary font-bold">
                  Onboarding Checklist
                </Typography>
                <p className="text-xs text-text-secondary mt-0.5">
                  Complete these steps to unlock active listing permissions and payouts.
                </p>
              </div>
              <div className="px-3 py-1 bg-surface-base dark:bg-slate-800 border border-border-subtle rounded-full text-xs font-bold text-text-primary font-mono shrink-0">
                {completedCount}/5 Steps Done
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-3.5">
              {steps.map((step) => (
                <div 
                  key={step.id} 
                  className={`p-3.5 rounded-xl border transition ${
                    step.isComplete 
                      ? 'bg-emerald-950/5 border-emerald-900/25 dark:bg-emerald-950/20' 
                      : 'bg-surface-base/60 border-border-subtle dark:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center gap-1.5 mb-1.5">
                    {step.isComplete ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    ) : (
                      <Circle className="h-4 w-4 text-text-muted shrink-0" />
                    )}
                    <span className={`text-xs font-bold ${step.isComplete ? 'text-emerald-500 dark:text-emerald-400' : 'text-text-secondary'}`}>
                      {step.label}
                    </span>
                  </div>
                  <p className="text-xs text-text-muted leading-normal">
                    {step.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : filteredListings.length === 0 ? (
        <div className="py-12 text-center space-y-3 bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle p-8">
          <Package className="w-10 h-10 text-text-muted opacity-40 mx-auto" />
          <p className="font-bold text-text-primary">No listings found in this tab</p>
          <p className="text-xs text-text-secondary">Try switching tabs or add a new item.</p>
          <Button variant="outline" size="sm" onClick={() => setActiveTab('all')}>
            View All Listings
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredListings.map(item => {
            const rawStatus = (item.status || '').toLowerCase()
            const isArchived = rawStatus === 'archived'
            const isDraft = rawStatus === 'draft' || (!item.is_published && !isArchived)
            const isLive = !isArchived && !isDraft && item.is_published
            const canDelete = !item.has_future_bookings

            return (
              <Card key={item.id} padding="none" interactive className={`!overflow-visible group relative flex flex-col ${isArchived ? 'opacity-90 grayscale-[0.25]' : ''}`}>
                <div className="aspect-[4/3] bg-surface-raised relative overflow-hidden rounded-t-xl">
                  {item.listing_images?.[0] ? (
                    <Image 
                      src={item.listing_images[0].image_url} 
                      alt={item.title} 
                      fill 
                      sizes="(max-width: 768px) 100vw, 33vw"
                      className="object-cover group-hover:scale-105 transition-transform duration-500" 
                    />
                  ) : (
                    <div className="flex items-center justify-center h-full text-text-muted">
                      <Car className="w-10 h-10 opacity-30" />
                    </div>
                  )}

                  {/* Status Badges */}
                  <div className="absolute top-3 right-3 flex flex-wrap gap-1.5 justify-end">
                    {isArchived ? (
                      <Badge variant="neutral" size="sm" className="bg-slate-900/90 text-white dark:bg-slate-800 border-slate-700 backdrop-blur-sm">
                        Offline
                      </Badge>
                    ) : isLive ? (
                      <Badge variant="success" size="sm" className="backdrop-blur-sm">
                        Published
                      </Badge>
                    ) : item.verification_status === 'VERIFIED' ? (
                      <Badge variant="success" size="sm" className="backdrop-blur-sm">
                        Verified — Ready
                      </Badge>
                    ) : item.verification_status === 'PENDING' ? (
                      <Badge variant="warning" size="sm" className="backdrop-blur-sm">
                        In Verification
                      </Badge>
                    ) : item.verification_status === 'REJECTED' ? (
                      <Badge variant="error" size="sm" className="backdrop-blur-sm">
                        Action Required
                      </Badge>
                    ) : (
                      <Badge variant="warning" size="sm" className="backdrop-blur-sm">
                        Draft
                      </Badge>
                    )}

                    {item.has_future_bookings && (
                      <Badge variant="neutral" size="sm" className="bg-amber-100/90 dark:bg-amber-950/90 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800 backdrop-blur-sm">
                        Booked
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="p-4 flex flex-col flex-1 justify-between gap-3">
                  <div>
                    <Typography variant="body-sm" className="font-bold text-text-primary truncate">{item.title}</Typography>
                    <Typography variant="body-xs" className="text-text-secondary mt-1 line-clamp-2 min-h-[32px]">
                      {item.description || 'No description provided.'}
                    </Typography>

                    {/* Booking Awareness Status Row */}
                    {item.has_future_bookings && (
                      <div className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400 font-semibold bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 rounded-lg border border-amber-200 dark:border-amber-900/60 mt-2">
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          {item.next_booking_date 
                            ? `Booked starting ${new Date(item.next_booking_date).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })}`
                            : 'Upcoming booking exists'}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="mt-auto pt-3 flex flex-col gap-2.5 border-t border-border-subtle/50">
                    <div className="flex items-center justify-between">
                      <div>
                        {item.category && ['cars', 'car'].includes(item.category.toLowerCase()) ? (
                          <div>
                            {(item.offers_self_drive ?? item.offersSelfDrive) && (item.offers_with_driver ?? item.offersWithDriver) ? (
                              <div className="flex flex-col">
                                <Typography variant="body-sm" className="font-extrabold text-brand-primary leading-tight">
                                  Self: ₹{(item.self_drive_price_per_day ?? item.selfDrivePricePerDay ?? item.price_per_day)?.toLocaleString('en-IN')}
                                </Typography>
                                <Typography variant="body-sm" className="font-extrabold text-purple-600 dark:text-purple-400 leading-tight">
                                  Driver: ₹{(item.with_driver_price_per_day ?? item.withDriverPricePerDay)?.toLocaleString('en-IN')}
                                </Typography>
                              </div>
                            ) : (item.offers_with_driver ?? item.offersWithDriver) ? (
                              <Typography variant="body-md" className="font-extrabold text-purple-600 dark:text-purple-400">
                                ₹{(item.with_driver_price_per_day ?? item.withDriverPricePerDay ?? item.price_per_day)?.toLocaleString('en-IN')}/day
                                <span className="text-[10px] font-semibold text-text-secondary block">With Driver only</span>
                              </Typography>
                            ) : (
                              <Typography variant="body-md" className="font-extrabold text-brand-primary">
                                ₹{(item.self_drive_price_per_day ?? item.selfDrivePricePerDay ?? item.price_per_day)?.toLocaleString('en-IN')}/day
                                <span className="text-[10px] font-semibold text-text-secondary block">Self Drive only</span>
                              </Typography>
                            )}
                          </div>
                        ) : (
                          <Typography variant="body-md" className="font-extrabold text-brand-primary">
                            ₹{item.price_per_day?.toLocaleString('en-IN')}/day
                          </Typography>
                        )}
                        <span className="text-[11px] text-text-muted font-medium">
                          {isArchived ? 'Offline / Paused' : isLive ? 'Live & Bookable' : 'Draft'}
                        </span>
                      </div>

                      {/* Primary Edit Button */}
                      <Link
                        href={`/owner/listings/${item.id}/edit`}
                        aria-label={`Edit ${item.title}`}
                        className="min-h-[36px] px-3.5 py-1.5 flex items-center justify-center gap-1.5 text-xs font-bold text-brand-primary hover:text-brand-hover transition-colors bg-brand-50 dark:bg-brand-950/30 rounded-xl hover:bg-brand-100 dark:hover:bg-brand-900/40 border border-brand-200/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </Link>
                    </div>

                    {/* Dedicated Feature Action Buttons Row */}
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {/* Online / Offline (Archive / Restore) Action Button */}
                      {isLive && (
                        <button
                          type="button"
                          onClick={() => setArchiveModalItem(item)}
                          disabled={actionLoading}
                          className="min-h-[36px] px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl border border-slate-300 dark:border-slate-700 transition flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                          title="Turn Off Bookings (Make Listing Offline)"
                        >
                          <EyeOff className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          <span>Turn Off</span>
                        </button>
                      )}

                      {isArchived && (
                        <button
                          type="button"
                          onClick={() => handleRestore(item)}
                          disabled={actionLoading}
                          className="min-h-[36px] px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 rounded-xl border border-emerald-200 dark:border-emerald-800 transition flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                          title="Turn On Bookings (Make Listing Live)"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>Turn On (Live)</span>
                        </button>
                      )}

                      {isDraft && (
                        item.verification_status === 'VERIFIED' ? (
                          <button
                            type="button"
                            onClick={() => handlePublishDraft(item.id)}
                            disabled={actionLoading}
                            className="min-h-[36px] px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 rounded-xl border border-emerald-200 dark:border-emerald-800 transition flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                            title="Publish Listing"
                          >
                            <Rocket className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>Publish</span>
                          </button>
                        ) : item.verification_status === 'PENDING' ? (
                          <button
                            type="button"
                            disabled
                            className="min-h-[36px] px-2.5 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded-xl border border-amber-200 dark:border-amber-800 opacity-85 cursor-not-allowed flex items-center justify-center gap-1.5"
                            title="Awaiting Admin Verification"
                          >
                            <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>Awaiting Review</span>
                          </button>
                        ) : item.verification_status === 'REJECTED' ? (
                          <Link
                            href={`/owner/listings/${item.id}/edit`}
                            className="min-h-[36px] px-2.5 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 rounded-xl border border-rose-200 dark:border-rose-800 transition flex items-center justify-center gap-1.5"
                            title="Fix issues and resubmit for verification"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                            <span>Fix &amp; Resubmit</span>
                          </Link>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSubmitForVerification(item.id)}
                            disabled={actionLoading}
                            className="min-h-[36px] px-2.5 py-1.5 text-xs font-semibold text-brand-primary bg-brand-primary/10 hover:bg-brand-primary/20 rounded-xl border border-brand-primary/30 transition flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
                            title="Submit Vehicle Details for Document Verification"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                            <span>Submit for Verification</span>
                          </button>
                        )
                      )}

                      {/* Delete Action Button */}
                      <button
                        type="button"
                        onClick={() => handleDeleteClick(item)}
                        disabled={actionLoading}
                        className={`min-h-[36px] px-2.5 py-1.5 text-xs font-semibold rounded-xl border transition flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 ${
                          canDelete
                            ? 'text-status-danger-text bg-status-danger-bg hover:bg-red-100 dark:hover:bg-red-950/50 border-red-200 dark:border-red-900/50'
                            : 'text-text-muted bg-surface-base border-border-subtle cursor-pointer opacity-85 hover:opacity-100'
                        }`}
                        title={
                          canDelete
                            ? 'Delete Listing'
                            : 'Cannot delete while upcoming bookings exist. Click for details.'
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{canDelete ? 'Delete' : 'Delete (Locked)'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {/* ── Modal: Archive / Turn Off Bookings ──────────────────────────────── */}
      {archiveModalItem && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-150">
          <div className="bg-surface-lowest dark:bg-surface-subtle border border-border-subtle rounded-3xl max-w-md w-full my-auto max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-100 dark:bg-amber-950 flex items-center justify-center text-amber-600 shrink-0">
                <EyeOff className="w-5 h-5" />
              </div>
              <button 
                onClick={() => setArchiveModalItem(null)}
                className="text-text-muted hover:text-text-primary transition p-1"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              <h3 className="text-lg font-bold text-text-primary">
                Turn off bookings for this item?
              </h3>
              <p className="text-sm text-text-secondary leading-relaxed">
                It will go offline and renters will no longer see it, but you can restore it anytime.
              </p>
              <div className="p-3 bg-surface-base dark:bg-slate-800 rounded-xl border border-border-subtle text-xs text-text-muted">
                Item: <strong className="text-text-primary">{archiveModalItem.title}</strong>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setArchiveModalItem(null)}
                disabled={actionLoading}
              >
                Cancel
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleArchiveConfirm}
                disabled={actionLoading}
                className="bg-slate-800 text-white hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 gap-2"
              >
                {actionLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                Turn Off Bookings
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Confirm Delete Listing ───────────────────────────────────── */}
      {deleteModalItem && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-150">
          <div className="bg-surface-lowest dark:bg-surface-subtle border border-border-subtle rounded-3xl max-w-md w-full my-auto max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-100 dark:bg-rose-950 flex items-center justify-center text-rose-600 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <button 
                onClick={() => setDeleteModalItem(null)}
                className="text-text-muted hover:text-text-primary transition p-1"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              <h3 className="text-lg font-bold text-text-primary">
                Delete listing?
              </h3>
              <p className="text-sm text-text-secondary leading-relaxed">
                This will remove the listing from your inventory. Booking history will be preserved. This action cannot be easily undone.
              </p>
              <div className="p-3 bg-surface-base dark:bg-slate-800 rounded-xl border border-border-subtle text-xs text-text-muted">
                Item: <strong className="text-text-primary">{deleteModalItem.title}</strong>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDeleteModalItem(null)}
                disabled={actionLoading}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleDeleteConfirm}
                disabled={actionLoading}
                className="bg-rose-600 hover:bg-rose-700 text-white gap-2"
              >
                {actionLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                Delete Listing
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Blocked Delete (Future Bookings Exist) ────────────────────── */}
      {blockedDeleteModalItem && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-150">
          <div className="bg-surface-lowest dark:bg-surface-subtle border border-border-subtle rounded-3xl max-w-md w-full my-auto max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-100 dark:bg-amber-950 flex items-center justify-center text-amber-600 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <button 
                onClick={() => setBlockedDeleteModalItem(null)}
                className="text-text-muted hover:text-text-primary transition p-1"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const isItemArchived = (blockedDeleteModalItem.status || '').toLowerCase() === 'archived';
              return (
                <>
                  <div className="space-y-2">
                    <h3 className="text-lg font-bold text-text-primary">
                      Cannot Delete Listing
                    </h3>
                    <p className="text-sm text-text-secondary leading-relaxed">
                      {isItemArchived 
                        ? 'This listing has upcoming or active bookings. It is already offline, but cannot be removed until all rentals conclude.'
                        : 'This listing has upcoming bookings. Turn off new bookings instead to hide it from renters.'}
                    </p>
                    <div className="p-3 bg-amber-50 dark:bg-amber-950/40 rounded-xl border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-300">
                      Item: <strong>{blockedDeleteModalItem.title}</strong> has active reservations and cannot be safely deleted until all rentals conclude.
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-3 pt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setBlockedDeleteModalItem(null)}
                    >
                      {isItemArchived ? 'OK' : 'Close'}
                    </Button>
                    {!isItemArchived && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          const item = blockedDeleteModalItem;
                          setBlockedDeleteModalItem(null);
                          setArchiveModalItem(item);
                        }}
                        className="gap-2"
                      >
                        <EyeOff className="w-4 h-4" />
                        Turn Off Bookings Instead
                      </Button>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  )
}
